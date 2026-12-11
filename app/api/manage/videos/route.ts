import fs from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { isLocalSameOriginRequest } from "@/lib/maintenance-security";
import { parseVideos, videoByBvid, videoById, videos } from "@/lib/videos";
import { ContentVersionConflictError, expectedContentVersion, saveLocalContent } from "@/lib/local-content-store";

export const dynamic = "force-dynamic";
const MAX_BODY_SIZE = 2_000_000;

export async function POST(request: Request) {
  if (!isLocalSameOriginRequest(request)) return NextResponse.json({ error: "此接口仅允许本机开发环境访问。" }, { status: 404 });
  try {
    const bodyText = await request.text();
    if (bodyText.length > MAX_BODY_SIZE) return NextResponse.json({ error: "视频库数据过大。" }, { status: 413 });
    const parsed = parseVideos(JSON.parse(bodyText));
    const nextIds = new Set(parsed.map((video) => video.id));
    const contentDirectory = path.resolve(process.cwd(), "content");
    const [peopleText, eventsText, momentsText] = await Promise.all([
      fs.readFile(path.join(contentDirectory, "people.json"), "utf8"),
      fs.readFile(path.join(contentDirectory, "timeline-events.json"), "utf8"),
      fs.readFile(path.join(contentDirectory, "home-moments.json"), "utf8"),
    ]);
    const currentPeople = JSON.parse(peopleText) as Array<{ name: string; videoIds: string[] }>;
    const currentEvents = JSON.parse(eventsText) as Array<{ title: string; videoIds: string[] }>;
    const currentMoments = JSON.parse(momentsText) as { moments: Array<{ videoId: string; shortTitle: string }> };
    const references = [
      ...currentPeople.flatMap((person) => person.videoIds.map((videoId) => ({ videoId, owner: `嘉宾“${person.name}”` }))),
      ...currentEvents.flatMap((event) => event.videoIds.map((videoId) => ({ videoId, owner: `行程“${event.title}”` }))),
      ...currentMoments.moments.map((moment) => ({ videoId: moment.videoId, owner: `首页精选“${moment.shortTitle}”` })),
    ];
    const missing = references.find((reference) => !nextIds.has(reference.videoId));
    if (missing) return NextResponse.json({ error: `${missing.owner}仍在引用该视频，请先解除关联。` }, { status: 409 });

    const saved = await saveLocalContent({ file: "videos.json", value: parsed, expectedVersion: expectedContentVersion(request) });
    videos.splice(0, videos.length, ...parsed);
    videoById.clear();
    videoByBvid.clear();
    parsed.forEach((video) => { videoById.set(video.id, video); videoByBvid.set(video.bvid, video); });
    return NextResponse.json({ ok: true, videos: parsed, version: saved.version }, { headers: { ETag: `"${saved.version}"` } });
  } catch (error) {
    if (error instanceof ContentVersionConflictError) {
      return NextResponse.json({ error: error.message, currentVersion: error.currentVersion }, { status: 409 });
    }
    if (error instanceof ZodError) {
      const issue = error.issues[0];
      return NextResponse.json({ error: `${issue.message}${issue.path.length ? `（${issue.path.join(" → ")}）` : ""}` }, { status: 400 });
    }
    if (error instanceof SyntaxError) return NextResponse.json({ error: "提交的数据格式不正确。" }, { status: 400 });
    return NextResponse.json({ error: error instanceof Error ? error.message : "保存失败。" }, { status: 500 });
  }
}
