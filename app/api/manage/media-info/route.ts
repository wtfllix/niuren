import fs from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import sharp from "sharp";
import { isLocalReadRequest } from "@/lib/maintenance-security";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!isLocalReadRequest(request)) return NextResponse.json({ error: "此接口仅允许本机开发环境访问。" }, { status: 404 });
  const value = new URL(request.url).searchParams.get("path") ?? "";
  if (!/^\/images\/[a-zA-Z0-9/_.-]+$/.test(value) || value.includes("..")) {
    return NextResponse.json({ error: "图片路径无效。" }, { status: 400 });
  }
  const publicDirectory = path.resolve(process.cwd(), "public");
  const target = path.resolve(publicDirectory, value.slice(1));
  if (!target.startsWith(`${publicDirectory}${path.sep}`)) return NextResponse.json({ error: "图片路径无效。" }, { status: 400 });
  try {
    const stat = await fs.stat(target);
    const metadata = await sharp(target).metadata();
    return NextResponse.json({
      ok: true,
      exists: true,
      width: metadata.width,
      height: metadata.height,
      format: metadata.format,
      bytes: stat.size,
    });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return NextResponse.json({ ok: true, exists: false });
    }
    return NextResponse.json({ error: error instanceof Error ? error.message : "无法读取图片信息。" }, { status: 500 });
  }
}
