import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { parseHomeMoments, resolveHomeMoments } from "@/lib/home-moments";
import { isLocalSameOriginRequest } from "@/lib/maintenance-security";
import { ContentVersionConflictError, expectedContentVersion, saveLocalContent } from "@/lib/local-content-store";

export const dynamic = "force-dynamic";

const MAX_BODY_SIZE = 100_000;

export async function POST(request: Request) {
  if (!isLocalSameOriginRequest(request)) {
    return NextResponse.json({ error: "此接口仅允许本机开发环境访问。" }, { status: 404 });
  }

  const declaredLength = Number(request.headers.get("content-length") ?? 0);
  if (declaredLength > MAX_BODY_SIZE) {
    return NextResponse.json({ error: "首页轮播设置数据过大。" }, { status: 413 });
  }

  try {
    const bodyText = await request.text();
    if (bodyText.length > MAX_BODY_SIZE) {
      return NextResponse.json({ error: "首页轮播设置数据过大。" }, { status: 413 });
    }

    const parsed = parseHomeMoments(JSON.parse(bodyText));
    resolveHomeMoments(parsed);

    const saved = await saveLocalContent({ file: "home-moments.json", value: parsed, expectedVersion: expectedContentVersion(request) });
    return NextResponse.json({ ok: true, config: parsed, version: saved.version }, { headers: { ETag: `"${saved.version}"` } });
  } catch (error) {
    if (error instanceof ContentVersionConflictError) {
      return NextResponse.json({ error: error.message, currentVersion: error.currentVersion }, { status: 409 });
    }
    if (error instanceof ZodError) {
      const firstIssue = error.issues[0];
      const location = firstIssue.path.length ? `（${firstIssue.path.join(" → ")}）` : "";
      return NextResponse.json({ error: `${firstIssue.message}${location}` }, { status: 400 });
    }
    if (error instanceof SyntaxError) {
      return NextResponse.json({ error: "提交的数据格式不正确。" }, { status: 400 });
    }
    const message = error instanceof Error ? error.message : "保存失败。";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
