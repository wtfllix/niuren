import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { people } from "@/lib/content";
import { getCommentAdminIdentity } from "@/lib/comment-admin";
import { commentsEnabled, getCommentsForReview, reviewComment } from "@/lib/comment-server";
import type { AdminModerationItem, CommentStatus, ModerationSource } from "@/lib/comment-types";
import { moderationReviewRequestSchema } from "@/lib/comment-validation";
import { getEventCommentsForReview, reviewEventComment } from "@/lib/event-comment-server";
import {
  ModerationItemsNotFoundError,
  reviewModerationItems,
} from "@/lib/moderation-server";
import {
  getNiurenNotesForReview,
  niurenNotesEnabled,
  reviewNiurenNote,
  setNiurenNotePinned,
} from "@/lib/niuren-note-server";
import { validRatingOrigin } from "@/lib/rating-security";
import { timelineEvents } from "@/lib/timeline-events";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const validStatuses = new Set<CommentStatus>(["pending", "approved", "rejected"]);
const validSources = new Set<ModerationSource | "all">(["all", "person", "event", "note"]);
const personNames = new Map(people.map((person) => [person.id, person.name]));
const eventTitles = new Map(timelineEvents.map((event) => [event.id, event.title]));
const MAX_REVIEW_BODY_BYTES = 64 * 1_024;

function unauthorized() {
  return NextResponse.json({ error: "没有审核权限。" }, { status: 401 });
}

export async function GET(request: NextRequest) {
  const identity = await getCommentAdminIdentity(request.headers);
  if (!identity) return unauthorized();
  const requestedStatus = request.nextUrl.searchParams.get("status") ?? "pending";
  const requestedSource = request.nextUrl.searchParams.get("source") ?? "all";
  if (!validStatuses.has(requestedStatus as CommentStatus)) {
    return NextResponse.json({ error: "审核状态无效。" }, { status: 400 });
  }
  if (!validSources.has(requestedSource as ModerationSource | "all")) {
    return NextResponse.json({ error: "留言类型无效。" }, { status: 400 });
  }
  const personEnabled = commentsEnabled();
  const noteEnabled = niurenNotesEnabled();
  if (
    (!personEnabled && !noteEnabled)
    || (requestedSource === "person" && !personEnabled)
    || (requestedSource === "event" && !personEnabled)
    || (requestedSource === "note" && !noteEnabled)
  ) {
    return NextResponse.json({ error: "对应的留言功能尚未启用。" }, { status: 503 });
  }
  try {
    const status = requestedStatus as CommentStatus;
    const includePerson = personEnabled && ["all", "person"].includes(requestedSource);
    const includeEvents = personEnabled && ["all", "event"].includes(requestedSource);
    const includeNotes = noteEnabled && ["all", "note"].includes(requestedSource);
    const [personComments, eventComments, notes] = await Promise.all([
      includePerson ? getCommentsForReview(status) : Promise.resolve([]),
      includeEvents ? getEventCommentsForReview(status) : Promise.resolve([]),
      includeNotes ? getNiurenNotesForReview(status) : Promise.resolve([]),
    ]);
    const items: AdminModerationItem[] = [
      ...personComments.map((comment) => ({
        id: comment.id,
        source: "person" as const,
        title: personNames.get(comment.personId) ?? "已移除的嘉宾",
        subtitle: "嘉宾留言",
        content: comment.content,
        status: comment.status,
        createdAt: comment.createdAt,
        reviewedAt: comment.reviewedAt,
        pinnedAt: null,
      })),
      ...notes.map((note) => ({
        id: note.id,
        source: "note" as const,
        title: note.nickname,
        subtitle: "写给牛人的便利贴",
        content: note.content,
        status: note.status,
        createdAt: note.createdAt,
        reviewedAt: note.reviewedAt,
        pinnedAt: note.pinnedAt,
      })),
      ...eventComments.map((comment) => ({
        id: comment.id,
        source: "event" as const,
        title: eventTitles.get(comment.eventId) ?? "已移除的行程节点",
        subtitle: "行程节点留言",
        content: comment.content,
        status: comment.status,
        createdAt: comment.createdAt,
        reviewedAt: comment.reviewedAt,
        pinnedAt: null,
      })),
    ].sort((left, right) => {
      if (Boolean(left.pinnedAt) !== Boolean(right.pinnedAt)) return left.pinnedAt ? -1 : 1;
      return right.createdAt.localeCompare(left.createdAt);
    });
    const response = NextResponse.json({ comments: items, reviewer: identity.email });
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch {
    return NextResponse.json({ error: "审核列表读取失败。" }, { status: 503 });
  }
}

export async function PATCH(request: NextRequest) {
  const identity = await getCommentAdminIdentity(request.headers);
  if (!identity) return unauthorized();
  if (!validRatingOrigin(request)) {
    return NextResponse.json({ error: "请求来源无效。" }, { status: 403 });
  }
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return NextResponse.json({ error: "请求格式无效。" }, { status: 415 });
  }
  if (Number(request.headers.get("content-length") ?? 0) > MAX_REVIEW_BODY_BYTES) {
    return NextResponse.json({ error: "请求内容过大。" }, { status: 413 });
  }
  try {
    const rawBody = await request.text();
    if (new TextEncoder().encode(rawBody).byteLength > MAX_REVIEW_BODY_BYTES) {
      return NextResponse.json({ error: "请求内容过大。" }, { status: 413 });
    }
    const body = moderationReviewRequestSchema.parse(JSON.parse(rawBody));
    const requestedSources = new Set(
      "items" in body ? body.items.map((item) => item.source) : [body.source],
    );
    if (
      (requestedSources.has("person") && !commentsEnabled())
      || (requestedSources.has("event") && !commentsEnabled())
      || (requestedSources.has("note") && !niurenNotesEnabled())
    ) {
      return NextResponse.json({ error: "对应的留言功能尚未启用。" }, { status: 503 });
    }
    if ("action" in body) {
      const result = await setNiurenNotePinned(body.id, body.pinned);
      if (!result) {
        return NextResponse.json({ error: "没有找到这条已通过的便利贴。" }, { status: 404 });
      }
      const response = NextResponse.json({ ok: true, pinnedAt: result.pinnedAt });
      response.headers.set("Cache-Control", "private, no-store");
      return response;
    }
    if ("items" in body) {
      const updated = await reviewModerationItems(body.items, body.status, identity.email);
      const response = NextResponse.json({ ok: true, updated });
      response.headers.set("Cache-Control", "private, no-store");
      return response;
    }
    const updated = body.source === "person"
      ? await reviewComment(body.id, body.status, identity.email)
      : body.source === "event"
        ? await reviewEventComment(body.id, body.status, identity.email)
        : await reviewNiurenNote(body.id, body.status, identity.email);
    if (!updated) return NextResponse.json({ error: "没有找到这条留言。" }, { status: 404 });
    const response = NextResponse.json({ ok: true });
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    if (error instanceof ModerationItemsNotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    if (error instanceof z.ZodError || error instanceof SyntaxError) {
      return NextResponse.json({ error: "审核请求无效。" }, { status: 400 });
    }
    return NextResponse.json({ error: "审核操作失败。" }, { status: 503 });
  }
}
