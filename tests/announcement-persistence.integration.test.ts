import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import EmbeddedPostgres from "embedded-postgres";
import { Client } from "pg";
import sharp from "sharp";
import { acknowledgeAnnouncement, getCurrentAnnouncementForUser, saveAnnouncement } from "@/lib/announcement-server";
import { uploadAnnouncementImage } from "@/lib/announcement-images";
import { GET } from "@/app/api/announcement-images/[file]/route";

let postgres: EmbeddedPostgres;
let client: Client;
let directory: string;

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), "niuren-announcement-persistence-"));
  const socket = createServer();
  await new Promise<void>((resolve, reject) => { socket.once("error", reject); socket.listen(0, "127.0.0.1", resolve); });
  const port = (socket.address() as { port: number }).port;
  await new Promise<void>((resolve) => socket.close(() => resolve()));
  postgres = new EmbeddedPostgres({ databaseDir: join(directory, "db"), port, user: "postgres", password: "test-only", persistent: false, onLog: () => {}, onError: () => {} });
  await postgres.initialise();
  await postgres.start();
  client = new Client({ host: "127.0.0.1", port, user: "postgres", password: "test-only", database: "postgres" });
  await client.connect();
  await client.query("CREATE TABLE auth_users (id TEXT PRIMARY KEY)");
  await client.query(await readFile("deploy/postgres/029-announcements.sql", "utf8"));
  vi.stubEnv("ANNOUNCEMENT_IMAGE_DIR", join(directory, "images"));
}, 30_000);

afterAll(async () => {
  await client?.end();
  await postgres?.stop();
  if (directory) await rm(directory, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

it("migrates the legacy constraint and saves real uploads without losing old content or acknowledgements", async () => {
  const input = { title: "旧公告", content: "正文", imageUrl: "/images/announcements/legacy.png", imageAlt: "旧图片", version: 1, startsAt: null, endsAt: null, isActive: true };
  await client.query("INSERT INTO auth_users (id) VALUES ('reader')");
  const legacy = await saveAnnouncement(input, client);
  await acknowledgeAnnouncement("reader", legacy.id, 1, client);
  const png = await sharp({ create: { width: 64, height: 80, channels: 3, background: "#abcdef" } }).png().toBuffer();
  const uploaded = await uploadAnnouncementImage(new File([png], "photo.png", { type: "image/png" }));
  // Reproduce the production failure against the actual pre-upgrade schema.
  await expect(saveAnnouncement({ ...input, imageUrl: uploaded.url }, client)).rejects.toMatchObject({ code: "23514", constraint: "announcements_image_url_check" });

  const migration = await readFile("deploy/postgres/040-announcement-upload-images.sql", "utf8");
  await client.query(migration);
  await client.query(migration); // Re-running a release remains safe.
  const saved = await saveAnnouncement({ ...input, title: "新配图公告", imageUrl: uploaded.url }, client);
  expect(saved.imageUrl).toBe(uploaded.url);
  expect((await getCurrentAnnouncementForUser("reader", client))?.id).toBe(saved.id);
  const image = await GET(new Request("http://localhost"), { params: Promise.resolve({ file: uploaded.url.split("/").at(-1)! }) });
  expect(image.status).toBe(200);
  expect((await sharp(Buffer.from(await image.arrayBuffer())).metadata()).format).toBe("webp");
  await acknowledgeAnnouncement("reader", saved.id, 1, client);
  expect(await getCurrentAnnouncementForUser("reader", client)).toBeNull();
  expect((await client.query("SELECT image_url FROM announcements WHERE id=$1", [legacy.id])).rows[0].image_url).toBe(input.imageUrl);
  expect((await client.query("SELECT COUNT(*)::int AS n FROM announcement_acknowledgements")).rows[0].n).toBe(2);

  for (const url of ["https://example.test/a.png", "/api/announcement-images/../secret.webp", `/api/announcement-images/${"a".repeat(64)}.svg`, `/api/announcement-images/${"a".repeat(64)}.webp?x=1`, "/images/announcements/../secret.png"]) {
    await expect(client.query("UPDATE announcements SET image_url=$1 WHERE id=$2", [url, saved.id])).rejects.toMatchObject({ code: "23514" });
  }
  await saveAnnouncement({ ...input, id: saved.id, imageUrl: null, imageAlt: null }, client);
  expect((await client.query("SELECT image_url,image_alt FROM announcements WHERE id=$1", [saved.id])).rows[0]).toEqual({ image_url: null, image_alt: null });
});
