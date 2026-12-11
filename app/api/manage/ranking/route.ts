import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { parseRankingCatalog } from "@/lib/ranking-items";
import { isLocalSameOriginRequest } from "@/lib/maintenance-security";
import { ContentVersionConflictError, expectedContentVersion, saveLocalContent } from "@/lib/local-content-store";

export const dynamic = "force-dynamic";

const MAX_BODY_SIZE = 1_000_000;

export async function POST(request: Request) {
  if (!isLocalSameOriginRequest(request)) {
    return NextResponse.json({ error: "此接口仅允许本机开发环境访问。" }, { status: 404 });
  }

  const declaredLength = Number(request.headers.get("content-length") ?? 0);
  if (declaredLength > MAX_BODY_SIZE) {
    return NextResponse.json({ error: "夯拉榜数据文件过大。" }, { status: 413 });
  }

  try {
    const bodyText = await request.text();
    if (bodyText.length > MAX_BODY_SIZE) {
      return NextResponse.json({ error: "夯拉榜数据文件过大。" }, { status: 413 });
    }

    const catalog = parseRankingCatalog(JSON.parse(bodyText));
    const saved = await saveLocalContent({ file: "ranking-items.json", value: catalog, expectedVersion: expectedContentVersion(request) });
    return NextResponse.json({ ok: true, catalog, version: saved.version }, { headers: { ETag: `"${saved.version}"` } });
  } catch (error) {
    if (error instanceof ContentVersionConflictError) {
      return NextResponse.json({ error: error.message, currentVersion: error.currentVersion }, { status: 409 });
    }
    if (error instanceof ZodError) {
      const issue = error.issues[0];
      const location = issue.path.length ? `（${issue.path.join(" → ")}）` : "";
      return NextResponse.json({ error: `${issue.message}${location}` }, { status: 400 });
    }
    if (error instanceof SyntaxError) {
      return NextResponse.json({ error: "提交的数据格式不正确。" }, { status: 400 });
    }
    return NextResponse.json({ error: error instanceof Error ? error.message : "保存失败。" }, { status: 400 });
  }
}
