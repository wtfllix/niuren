import { NextResponse } from "next/server";
import { commentsEnabled, getApprovedCommentFeed } from "@/lib/comment-server";
import { people } from "@/lib/content";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  if (!commentsEnabled()) {
    return NextResponse.json(
      { enabled: false, comments: [], error: "留言功能尚未启用。" },
      { status: 503 },
    );
  }

  try {
    const names = new Map(people.map((person) => [person.id, person.name]));
    const comments = (await getApprovedCommentFeed()).flatMap((comment) => {
      const personName = names.get(comment.personId);
      return personName ? [{ ...comment, personName }] : [];
    });
    const response = NextResponse.json({ enabled: true, comments });
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch {
    return NextResponse.json(
      { enabled: false, comments: [], error: "留言暂时无法读取。" },
      { status: 503 },
    );
  }
}
