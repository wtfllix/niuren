import fs from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { parsePeople } from "@/lib/content";
import { isLocalSameOriginRequest } from "@/lib/maintenance-security";

export const dynamic = "force-dynamic";

const MAX_BODY_SIZE = 1_000_000;

export async function POST(request: Request) {
  if (!isLocalSameOriginRequest(request)) {
    return NextResponse.json({ error: "此接口仅允许本机开发环境访问。" }, { status: 404 });
  }

  const declaredLength = Number(request.headers.get("content-length") ?? 0);
  if (declaredLength > MAX_BODY_SIZE) {
    return NextResponse.json({ error: "数据文件过大。" }, { status: 413 });
  }

  try {
    const bodyText = await request.text();
    if (bodyText.length > MAX_BODY_SIZE) {
      return NextResponse.json({ error: "数据文件过大。" }, { status: 413 });
    }

    const parsed = parsePeople(JSON.parse(bodyText));
    const sorted = [...parsed].sort((a, b) => a.firstSeen.localeCompare(b.firstSeen));
    const contentDirectory = path.resolve(process.cwd(), "content");
    const targetPath = path.resolve(contentDirectory, "people.json");
    const temporaryPath = path.resolve(contentDirectory, ".people.json.tmp");

    if (path.dirname(targetPath) !== contentDirectory || path.dirname(temporaryPath) !== contentDirectory) {
      throw new Error("内容文件路径校验失败。操作已停止。");
    }

    await fs.writeFile(temporaryPath, `${JSON.stringify(sorted, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
    await fs.rename(temporaryPath, targetPath);

    return NextResponse.json({ ok: true, people: sorted });
  } catch (error) {
    if (error instanceof ZodError) {
      const firstIssue = error.issues[0];
      const location = firstIssue.path.length ? `（${firstIssue.path.join(" → ")}）` : "";
      return NextResponse.json({ error: `${firstIssue.message}${location}` }, { status: 400 });
    }
    if (error instanceof SyntaxError) {
      return NextResponse.json({ error: "提交的数据格式不正确。" }, { status: 400 });
    }
    const message = error instanceof Error ? error.message : "保存失败。";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
