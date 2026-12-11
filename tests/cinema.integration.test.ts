import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import EmbeddedPostgres from "embedded-postgres";
import { Client } from "pg";
import sharp from "sharp";
import {
  CinemaError,
  createCinemaClip,
  createCinemaGame,
  createCinemaSubmission,
  deleteCinemaClip,
  deleteCinemaGame,
  getPublicCinemaGameBySlug,
  listManageCinemaGames,
  listManageCinemaSubmissions,
  listPublicCinemaClips,
  listPublicCinemaGames,
  listPublicRecentClips,
  updateCinemaClip,
  updateCinemaGame,
  reviewCinemaSubmission,
} from "@/lib/cinema/repository";
import {
  CinemaCoverError,
  cinemaCoverPath,
  fetchAndStoreBilibiliCover,
  uploadCinemaCoverFile,
} from "@/lib/cinema/covers";
import { GET as getCoverRoute } from "@/app/api/cinema-covers/[file]/route";
import { NextRequest } from "next/server";
import { GET as getManageGames, POST as postManageGames } from "@/app/api/manage/cinema/games/route";

let postgres: EmbeddedPostgres;
let client: Client;
let directory: string;

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), "niuren-cinema-integration-"));
  const socket = createServer();
  await new Promise<void>((resolve, reject) => {
    socket.once("error", reject);
    socket.listen(0, "127.0.0.1", resolve);
  });
  const port = (socket.address() as { port: number }).port;
  await new Promise<void>((resolve) => socket.close(() => resolve()));

  postgres = new EmbeddedPostgres({
    databaseDir: join(directory, "db"),
    port,
    user: "postgres",
    password: "test-only",
    persistent: false,
    onLog: () => {},
    onError: () => {},
  });
  await postgres.initialise();
  await postgres.start();

  client = new Client({
    host: "127.0.0.1",
    port,
    user: "postgres",
    password: "test-only",
    database: "postgres",
  });
  await client.connect();

  const migration = await readFile("deploy/postgres/044-cinema.sql", "utf8");
  await client.query(migration);
  // Idempotent re-run must succeed cleanly.
  await client.query(migration);
  const submissionMigration = await readFile("deploy/postgres/046-cinema-submissions.sql", "utf8");
  await client.query(submissionMigration);
  await client.query(submissionMigration);

  vi.stubEnv("CINEMA_COVER_DIR", join(directory, "covers"));
}, 30_000);

afterAll(async () => {
  await client?.end();
  await postgres?.stop();
  if (directory) await rm(directory, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

describe("cinema database, visibility, dedupe, and cover storage", () => {
  it("stores pending submissions, deduplicates active videos, and records review", async () => {
    const submission = await createCinemaSubmission({
      gameName: "PUBG",
      sourceUrl: "BV1cc411c7mD",
      submitterHash: "c".repeat(64),
    }, client);
    expect(submission.status).toBe("pending");
    expect(submission.sourceUrl).toBe("https://www.bilibili.com/video/BV1cc411c7mD/");
    expect((await listManageCinemaSubmissions({ status: "pending" }, client)).map((item) => item.id)).toContain(submission.id);

    await expect(createCinemaSubmission({
      gameName: "另一个名字",
      sourceUrl: "BV1cc411c7mD",
      submitterHash: "d".repeat(64),
    }, client)).rejects.toMatchObject({ status: 409 });

    const reviewed = await reviewCinemaSubmission(submission.id, "reviewed", "admin@example.com", client);
    expect(reviewed.status).toBe("reviewed");
    expect(reviewed.reviewedBy).toBe("admin@example.com");
    expect((await listManageCinemaSubmissions({ status: "reviewed" }, client)).map((item) => item.id)).toContain(submission.id);
  });

  it("processes, deduplicates, serves, and protects cover images", async () => {
    const png = await sharp({
      create: { width: 120, height: 160, channels: 3, background: "#506844" },
    }).png().toBuffer();

    const first = await uploadCinemaCoverFile(new File([png], "cover.png", { type: "image/png" }));
    const second = await uploadCinemaCoverFile(new File([png], "same.png", { type: "image/png" }));
    expect(first.url).toMatch(/^\/api\/cinema-covers\/[a-f0-9]{64}\.webp$/);
    expect(second.url).toBe(first.url);

    const response = await getCoverRoute(new Request("http://localhost"), {
      params: Promise.resolve({ file: first.filename }),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/webp");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    const decoded = await sharp(Buffer.from(await response.arrayBuffer())).metadata();
    expect(decoded.format).toBe("webp");

    // Path traversal & invalid filenames rejected.
    expect(() => cinemaCoverPath("../secret.webp")).toThrow(CinemaCoverError);
    expect(() => cinemaCoverPath("not-a-hash.png")).toThrow(CinemaCoverError);
    const badRes = await getCoverRoute(new Request("http://localhost"), {
      params: Promise.resolve({ file: "../secret.webp" }),
    });
    expect(badRes.status).toBe(404);

    // Invalid format / oversized image rejected.
    await expect(
      uploadCinemaCoverFile(new File([Buffer.from("not-an-image")], "fake.png", { type: "image/png" })),
    ).rejects.toThrow(CinemaCoverError);

    // External cover fetch enforces CDN whitelist and SSRF check.
    await expect(
      fetchAndStoreBilibiliCover("https://evil.example.com/pic.jpg", {
        lookupFn: async () => [{ address: "110.242.68.66" }],
      }),
    ).rejects.toThrow(CinemaCoverError);

    const fetched = await fetchAndStoreBilibiliCover("http://i0.hdslb.com/bfs/archive/test.png", {
      lookupFn: async () => [{ address: "110.242.68.66" }],
      fetchImpl: async () => new Response(new Uint8Array(png), { status: 200 }),
    });
    expect(fetched.url).toBe(first.url);
  });

  it("enforces visibility, empty-game hiding, first-publish time, dedupe, RESTRICT delete, and pagination", async () => {
    const gameA = await createCinemaGame({
      name: "绝地求生",
      slug: "pubg-test",
      coverUrl: null,
      description: "吃鸡直播切片合集",
      sortOrder: 1,
      isVisible: true,
    }, client);

    const gameEmpty = await createCinemaGame({
      name: "空游戏分类",
      slug: "empty-game",
      coverUrl: null,
      description: null,
      sortOrder: 0,
      isVisible: true,
    }, client);

    const gameHidden = await createCinemaGame({
      name: "隐藏游戏",
      slug: "hidden-game",
      coverUrl: null,
      description: null,
      sortOrder: 2,
      isVisible: false,
    }, client);

    // Empty game is visible in admin, hidden on public storefront and 404 on detail lookup.
    expect((await listManageCinemaGames(client)).length).toBeGreaterThanOrEqual(3);
    expect(await listPublicCinemaGames({}, client)).toEqual([]);
    expect(await getPublicCinemaGameBySlug("empty-game", client)).toBeNull();

    // Draft clip does not set published_at and never leaks publicly.
    const draftClip = await createCinemaClip({
      gameId: gameA.id,
      sourceUrl: "https://www.bilibili.com/video/BV1aa411c7mD/?p=1&spm_id_from=333",
      title: "初版草稿切片",
      coverUrl: null,
      author: "牛棚切片员",
      durationSeconds: 320,
      liveDate: "2026-05-01",
      sourcePublishedAt: "2026-05-02T10:00:00.000Z",
      description: null,
      status: "draft",
    }, client);
    expect(draftClip.publishedAt).toBeNull();
    expect(draftClip.part).toBe(1);
    expect(draftClip.sourceUrl).toBe("https://www.bilibili.com/video/BV1aa411c7mD/");
    expect(await listPublicRecentClips(8, client)).toEqual([]);

    // Duplicate detection across p=1 and no-p even when existing clip is a draft.
    await expect(createCinemaClip({
      gameId: gameA.id,
      sourceUrl: "BV1aa411c7mD",
      title: "重复分P1",
      coverUrl: null,
      author: "",
      durationSeconds: null,
      liveDate: null,
      sourcePublishedAt: null,
      description: null,
      status: "published",
    }, client)).rejects.toThrow(CinemaError);

    // Different part (P2) of same BVID coexists cleanly.
    const part2Clip = await createCinemaClip({
      gameId: gameA.id,
      sourceUrl: "https://www.bilibili.com/video/BV1aa411c7mD/?p=2",
      title: "同视频第二集",
      coverUrl: null,
      author: "牛棚切片员",
      durationSeconds: 480,
      liveDate: "2026-05-01",
      sourcePublishedAt: null,
      description: null,
      status: "published",
    }, client);
    expect(part2Clip.part).toBe(2);
    expect(part2Clip.publishedAt).toBeTruthy();

    // First-publish semantics: draft -> published sets publishedAt; editing and hiding/republishing preserve it.
    const published = await updateCinemaClip(draftClip.id, {
      gameId: gameA.id,
      sourceUrl: draftClip.sourceUrl,
      title: "首次发布标题",
      coverUrl: null,
      author: "牛棚切片员",
      durationSeconds: 320,
      liveDate: "2026-05-01",
      sourcePublishedAt: "2026-05-02T10:00:00.000Z",
      description: "补充备注",
      status: "published",
    }, client);
    const firstPublishedAt = published.publishedAt;
    expect(firstPublishedAt).toBeTruthy();

    const edited = await updateCinemaClip(draftClip.id, {
      gameId: gameA.id,
      sourceUrl: draftClip.sourceUrl,
      title: "修改后的标题",
      coverUrl: null,
      author: "牛棚切片员",
      durationSeconds: 320,
      liveDate: "2026-05-01",
      sourcePublishedAt: "2026-05-02T10:00:00.000Z",
      description: "再次修改",
      status: "hidden",
    }, client);
    expect(edited.publishedAt).toBe(firstPublishedAt);

    const republished = await updateCinemaClip(draftClip.id, {
      gameId: gameA.id,
      sourceUrl: draftClip.sourceUrl,
      title: "重新发布标题",
      coverUrl: null,
      author: "牛棚切片员",
      durationSeconds: 320,
      liveDate: "2026-05-01",
      sourcePublishedAt: "2026-05-02T10:00:00.000Z",
      description: "重新发布",
      status: "published",
    }, client);
    expect(republished.publishedAt).toBe(firstPublishedAt);

    // Hidden game's published clip must never leak publicly.
    const hiddenGameClip = await createCinemaClip({
      gameId: gameHidden.id,
      sourceUrl: "BV1bb411c7mD",
      title: "隐藏游戏里的已发布切片",
      coverUrl: null,
      author: "测试UP",
      durationSeconds: 100,
      liveDate: null,
      sourcePublishedAt: null,
      description: null,
      status: "published",
    }, client);
    expect(await getPublicCinemaGameBySlug("hidden-game", client)).toBeNull();
    const publicSearch = await listPublicCinemaClips({ query: "隐藏游戏里" }, client);
    expect(publicSearch.items).toEqual([]);

    // RESTRICT delete protection: game with clips cannot be deleted; empty game can be deleted.
    await expect(deleteCinemaGame(gameHidden.id, client)).rejects.toThrow(CinemaError);
    await deleteCinemaGame(gameEmpty.id, client);

    // Seed 26 more published clips in gameA to verify 8-item recent cap and 24-item pagination.
    for (let i = 1; i <= 26; i += 1) {
      const suffix = String(i).padStart(2, "0");
      await createCinemaClip({
        gameId: gameA.id,
        sourceUrl: `https://www.bilibili.com/video/BV1cc411c7${suffix}/`,
        title: `分页测试切片 #${suffix}`,
        coverUrl: null,
        author: "分页UP",
        durationSeconds: 60 + i,
        liveDate: null,
        sourcePublishedAt: null,
        description: null,
        status: "published",
      }, client);
    }

    const recent = await listPublicRecentClips(8, client);
    expect(recent).toHaveLength(8);

    const page1 = await listPublicCinemaClips({ gameId: gameA.id, page: 1, pageSize: 24 }, client);
    const page2 = await listPublicCinemaClips({ gameId: gameA.id, page: 2, pageSize: 24 }, client);
    expect(page1.total).toBe(28);
    expect(page1.items).toHaveLength(24);
    expect(page2.items).toHaveLength(4);
    expect(page1.totalPages).toBe(2);

    // Clean up hidden game's clip, then deleting gameHidden succeeds.
    await deleteCinemaClip(hiddenGameClip.id, client);
    await updateCinemaGame(gameHidden.id, {
      name: "隐藏游戏",
      slug: "hidden-game",
      coverUrl: null,
      description: null,
      sortOrder: 9,
      isVisible: false,
    }, client);
    await deleteCinemaGame(gameHidden.id, client);
  });

  it("rejects unauthorized manage requests in production mode and blocks cross-origin writes", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("AUTH_ENABLED", "false");
    const unauthorized = await getManageGames(new NextRequest("http://localhost:3000/api/manage/cinema/games"));
    expect(unauthorized.status).toBe(401);
    expect(unauthorized.headers.get("cache-control")).toBe("private, no-store");

    vi.stubEnv("NODE_ENV", "development");
    const crossOrigin = await postManageGames(new NextRequest("http://localhost:3000/api/manage/cinema/games", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://evil.example.com",
        host: "localhost:3000",
      },
      body: JSON.stringify({ name: "CSRF", slug: "csrf", sortOrder: 0, isVisible: true }),
    }));
    expect(crossOrigin.status).toBe(403);

    const wrongContentType = await postManageGames(new NextRequest("http://localhost:3000/api/manage/cinema/games", {
      method: "POST",
      headers: {
        "content-type": "text/plain",
        origin: "http://localhost:3000",
        host: "localhost:3000",
      },
      body: "not-json",
    }));
    expect(wrongContentType.status).toBe(415);

    vi.stubEnv("NODE_ENV", "test");
  });
});
