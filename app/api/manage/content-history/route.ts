import { NextResponse } from "next/server";
import { z } from "zod";
import { isLocalReadRequest, isLocalSameOriginRequest } from "@/lib/maintenance-security";
import {
  ContentVersionConflictError,
  expectedContentVersion,
  listLocalContentHistory,
  LOCAL_CONTENT_FILES,
  readLocalContentHistory,
  saveLocalContent,
  type LocalContentFile,
} from "@/lib/local-content-store";
import { parsePeople } from "@/lib/content";
import { parseVideos } from "@/lib/videos";
import { parseTimelineEvents } from "@/lib/timeline-events";
import { parseHomeMoments } from "@/lib/home-moments";
import { parseMusic } from "@/lib/music";
import { parseRankingCatalog } from "@/lib/ranking-items";

export const dynamic = "force-dynamic";

const restoreSchema = z.object({
  file: z.enum(LOCAL_CONTENT_FILES),
  snapshotId: z.string().regex(/^\d{13}-[a-f0-9]{12}\.json$/),
  expectedVersion: z.string().regex(/^[a-f0-9]{64}$/),
});

const parsers: Record<LocalContentFile, (value: unknown) => unknown> = {
  "people.json": parsePeople,
  "videos.json": parseVideos,
  "timeline-events.json": parseTimelineEvents,
  "home-moments.json": parseHomeMoments,
  "music.json": parseMusic,
  "ranking-items.json": parseRankingCatalog,
};

function allowedFile(value: string | null): value is LocalContentFile {
  return Boolean(value && LOCAL_CONTENT_FILES.includes(value as LocalContentFile));
}

export async function GET(request: Request) {
  if (!isLocalReadRequest(request)) return NextResponse.json({ error: "此接口仅允许本机开发环境访问。" }, { status: 404 });
  const file = new URL(request.url).searchParams.get("file");
  if (!allowedFile(file)) return NextResponse.json({ error: "内容文件无效。" }, { status: 400 });
  const snapshots = await listLocalContentHistory(file);
  return NextResponse.json({ ok: true, snapshots });
}

export async function POST(request: Request) {
  if (!isLocalSameOriginRequest(request)) return NextResponse.json({ error: "此接口仅允许本机开发环境访问。" }, { status: 404 });
  try {
    const body = restoreSchema.parse(await request.json());
    const raw = await readLocalContentHistory(body.file, body.snapshotId);
    const value = parsers[body.file](raw);
    const saved = await saveLocalContent({ file: body.file, value, expectedVersion: expectedContentVersion(request) || body.expectedVersion });
    return NextResponse.json({ ok: true, ...saved }, { headers: { ETag: `"${saved.version}"` } });
  } catch (error) {
    if (error instanceof ContentVersionConflictError) {
      return NextResponse.json({ error: error.message, currentVersion: error.currentVersion }, { status: 409 });
    }
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues[0]?.message ?? "历史快照校验失败。" }, { status: 400 });
    }
    return NextResponse.json({ error: error instanceof Error ? error.message : "恢复失败。" }, { status: 400 });
  }
}
