import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { announcementImagePath, MAX_ANNOUNCEMENT_IMAGE_BYTES, uploadAnnouncementImage } from "@/lib/announcement-images";
import { isValidAnnouncementImageUrl } from "@/lib/announcement-image-url";
import { GET } from "@/app/api/announcement-images/[file]/route";
import { POST } from "@/app/api/manage/announcements/images/route";

const mocks = vi.hoisted(() => ({ admin: vi.fn(), origin: vi.fn() }));
vi.mock("@/lib/comment-admin", () => ({ getCommentAdminIdentity: mocks.admin }));
vi.mock("@/lib/rating-security", () => ({ validRatingOrigin: mocks.origin }));

let directory: string;
const image = async () => new File([await sharp({ create: { width: 80, height: 120, channels: 4, background: "#abcdef" } }).png().toBuffer()], "photo.png", { type: "image/png" });
function request(file?: File) {
  const form = new FormData();
  if (file) form.set("file", file);
  return new NextRequest("http://localhost/api/manage/announcements/images", { method: "POST", body: form });
}
const readImage = (filename: string) => GET(new Request("http://localhost"), { params: Promise.resolve({ file: filename }) });

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "announcement-images-"));
  vi.stubEnv("ANNOUNCEMENT_IMAGE_DIR", directory);
  mocks.admin.mockResolvedValue({ email: "admin" });
  mocks.origin.mockReturnValue(true);
});
afterEach(async () => { vi.unstubAllEnvs(); await rm(directory, { recursive: true, force: true }); });

describe("persistent announcement images", () => {
  it("uploads, decodes and serves immutable WebP from persistent storage", async () => {
    const response = await POST(request(await image()));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const result = await response.json();
    expect(result).toMatchObject({ width: 80, height: 120 });
    expect(isValidAnnouncementImageUrl(result.url)).toBe(true);
    const filename = result.url.split("/").at(-1);
    const stored = await readFile(announcementImagePath(filename));
    expect((await sharp(stored).metadata()).format).toBe("webp");
    const served = await readImage(filename);
    expect(served.status).toBe(200);
    expect(served.headers.get("content-type")).toBe("image/webp");
    expect(served.headers.get("cache-control")).toContain("immutable");
    expect(Buffer.from(await served.arrayBuffer())).toEqual(stored);
    // Storage depends only on the configured directory and URL, not process state.
    const previousRoot = directory;
    vi.stubEnv("ANNOUNCEMENT_IMAGE_DIR", join(directory, "different-root"));
    expect((await readImage(filename)).status).toBe(404);
    vi.stubEnv("ANNOUNCEMENT_IMAGE_DIR", previousRoot);
    expect((await readImage(filename)).status).toBe(200);
  });

  it("publishes concurrent duplicate uploads atomically with one hash file", async () => {
    const file = await image();
    const results = await Promise.all([uploadAnnouncementImage(file), uploadAnnouncementImage(file)]);
    expect(results[0].url).toBe(results[1].url);
    expect(await readdir(directory)).toEqual([results[0].url.split("/").at(-1)]);
  });

  it("rejects non-admins and cross-origin requests before reading the body", async () => {
    mocks.admin.mockResolvedValueOnce(null);
    expect((await POST(request(await image()))).status).toBe(401);
    mocks.origin.mockReturnValueOnce(false);
    expect((await POST(request(await image()))).status).toBe(403);
    expect(await readdir(directory)).toEqual([]);
  });

  it("rejects missing files, malformed forms and unsupported request types", async () => {
    expect((await POST(request())).status).toBe(400);
    expect((await POST(new NextRequest("http://localhost", { method: "POST", body: "{}", headers: { "Content-Type": "application/json" } }))).status).toBe(415);
    expect((await POST(new NextRequest("http://localhost", { method: "POST", body: "invalid", headers: { "Content-Type": "multipart/form-data; boundary=broken" } }))).status).toBe(400);
  });

  it("limits the actual body size without trusting Content-Length", async () => {
    const oversized = request();
    oversized.headers.set("content-length", String(MAX_ANNOUNCEMENT_IMAGE_BYTES + 16385));
    expect((await POST(oversized)).status).toBe(413);
    const chunked = new NextRequest("http://localhost", { method: "POST", body: new Uint8Array(MAX_ANNOUNCEMENT_IMAGE_BYTES + 16385), headers: { "Content-Type": "multipart/form-data; boundary=test" } });
    expect(chunked.headers.has("content-length")).toBe(false);
    expect((await POST(chunked)).status).toBe(413);
    expect((await POST(request(new File([new Uint8Array(MAX_ANNOUNCEMENT_IMAGE_BYTES + 1)], "large.png", { type: "image/png" })))).status).toBe(413);
  });

  it("rejects SVG, corrupt raster data, spoofed types, oversized dimensions and animations", async () => {
    const png = await image();
    const wide = await sharp({ create: { width: 4097, height: 1, channels: 3, background: "red" } }).png().toBuffer();
    const pixels = Buffer.from(Array.from({ length: 200 }, (_, index) => index < 100 ? [255, 0, 0] : [0, 0, 255]).flat());
    const animated = await sharp(pixels, { raw: { width: 10, height: 20, channels: 3, pageHeight: 10 } }).webp({ loop: 0, delay: [100, 100] }).toBuffer();
    expect((await sharp(animated).metadata()).pages).toBe(2);
    const files = [
      new File(["<svg />"], "image.svg", { type: "image/svg+xml" }),
      new File(["not a png"], "image.png", { type: "image/png" }),
      new File([await png.arrayBuffer()], "image.jpg", { type: "image/jpeg" }),
      new File([wide], "wide.png", { type: "image/png" }),
      new File([animated], "animated.webp", { type: "image/webp" }),
    ];
    for (const file of files) expect((await POST(request(file))).status, file.name).toBe(400);
    expect(await readdir(directory)).toEqual([]);
  });

  it("blocks traversal, arbitrary filenames and uncached missing images", async () => {
    for (const filename of ["../private.webp", "photo.svg", "photo.png", `${"a".repeat(64)}.webp`]) {
      const response = await readImage(filename);
      expect(response.status).toBe(404);
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
    expect(isValidAnnouncementImageUrl(`/api/announcement-images/${"a".repeat(64)}.webp`)).toBe(true);
    for (const url of ["/api/announcement-images/../private.webp", `/api/announcement-images/${"a".repeat(64)}.svg`, `/api/announcement-images/${"a".repeat(64)}.webp?x=1`]) expect(isValidAnnouncementImageUrl(url)).toBe(false);
  });
});
