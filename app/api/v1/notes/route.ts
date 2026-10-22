import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  DuplicateNiurenNoteError,
  getNiurenNotes,
  niurenNotesEnabled,
  NiurenNoteRateLimitError,
  submitNiurenNote,
  validNiurenNoteCursor,
} from "@/lib/niuren-note-server";
import {
  NIUREN_NOTE_NICKNAME_MAX_LENGTH,
  NIUREN_NOTE_SORTS,
  NIUREN_NOTES_PER_PAGE,
  type NiurenNoteSort,
} from "@/lib/niuren-note-types";
import { niurenNoteSubmissionSchema } from "@/lib/niuren-note-validation";
import { attachRatingCookie } from "@/lib/rating-device";
import { interactionDevice as ratingDevice } from "@/lib/interaction-device";
import { allowRatingWrite, ratingRequestIp, validRatingOrigin } from "@/lib/rating-security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function unavailable() {
  return NextResponse.json(
    { enabled: false, notes: [], count: 0, nextCursor: null, hasMore: false, error: "便利贴功能尚未启用。" },
    { status: 503 },
  );
}

export async function GET(request: NextRequest) {
  if (!niurenNotesEnabled()) return unavailable();
  const requestedSort = request.nextUrl.searchParams.get("sort") ?? "recent";
  if (!NIUREN_NOTE_SORTS.includes(requestedSort as NiurenNoteSort)) {
    return NextResponse.json({ error: "排序方式无效。" }, { status: 400 });
  }
  const sort = requestedSort as NiurenNoteSort;
  const nickname = request.nextUrl.searchParams.get("nickname")?.trim() ?? "";
  if (nickname.length > NIUREN_NOTE_NICKNAME_MAX_LENGTH) {
    return NextResponse.json({ error: "昵称搜索条件过长。" }, { status: 400 });
  }
  const cursor = request.nextUrl.searchParams.get("cursor") ?? undefined;
  const requestedPage = request.nextUrl.searchParams.get("page");
  const page = requestedPage === null ? undefined : Number(requestedPage);
  if (page !== undefined && (!/^[1-9]\d*$/.test(requestedPage!) || !Number.isSafeInteger(page)
    || page > Math.floor(Number.MAX_SAFE_INTEGER / NIUREN_NOTES_PER_PAGE) || cursor)) {
    return NextResponse.json({ error: "页码无效。" }, { status: 400 });
  }
  if (cursor && !validNiurenNoteCursor(cursor, sort)) {
    return NextResponse.json({ error: "分页参数无效。" }, { status: 400 });
  }
  try {
    const device = await ratingDevice(request);
    const result = page !== undefined
      ? await getNiurenNotes(undefined, device.deviceHash, sort, nickname, page)
      : nickname
      ? await getNiurenNotes(cursor, device.deviceHash, sort, nickname)
      : await getNiurenNotes(cursor, device.deviceHash, sort);
    const response = NextResponse.json({ enabled: true, ...result });
    response.headers.set("Cache-Control", "private, no-store");
    return attachRatingCookie(response, device);
  } catch {
    return NextResponse.json(
      { enabled: false, notes: [], count: 0, nextCursor: null, hasMore: false, error: "便利贴暂时无法读取。" },
      { status: 503 },
    );
  }
}

export async function POST(request: NextRequest) {
  if (!niurenNotesEnabled()) return unavailable();
  if (!validRatingOrigin(request)) {
    return NextResponse.json({ error: "请求来源无效。" }, { status: 403 });
  }
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return NextResponse.json({ error: "请求格式无效。" }, { status: 415 });
  }
  if (Number(request.headers.get("content-length") ?? 0) > 2_048) {
    return NextResponse.json({ error: "请求内容过大。" }, { status: 413 });
  }

  try {
    const device = await ratingDevice(request);
    const ip = ratingRequestIp(request);
    if (
      !allowRatingWrite(`niuren-note-ip:${ip}`, 8, 60 * 60 * 1_000)
      || !allowRatingWrite(`niuren-note-device:${device.deviceHash}`, 8, 60 * 60 * 1_000)
    ) {
      return NextResponse.json({ error: "提交太频繁，请稍后再试。" }, { status: 429 });
    }
    const rawBody = await request.text();
    if (new TextEncoder().encode(rawBody).byteLength > 2_048) {
      return NextResponse.json({ error: "请求内容过大。" }, { status: 413 });
    }
    const body = niurenNoteSubmissionSchema.parse(JSON.parse(rawBody));
    const { reward } = await submitNiurenNote(device.deviceHash, body.nickname, body.content, device.rewardSession);
    const response = NextResponse.json(
      { enabled: true, pending: true, message: "便利贴已提交，审核通过后会显示在墙上。", reward },
      { status: 201 },
    );
    response.headers.set("Cache-Control", "private, no-store");
    return attachRatingCookie(response, device);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues[0]?.message ?? "便利贴内容无效。" }, { status: 400 });
    }
    if (error instanceof SyntaxError) {
      return NextResponse.json({ error: "请求内容不是有效 JSON。" }, { status: 400 });
    }
    if (error instanceof NiurenNoteRateLimitError || error instanceof DuplicateNiurenNoteError) {
      return NextResponse.json({ error: error.message }, { status: 429 });
    }
    return NextResponse.json({ error: "便利贴提交失败，请稍后重试。" }, { status: 503 });
  }
}
