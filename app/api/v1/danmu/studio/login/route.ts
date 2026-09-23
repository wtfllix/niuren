import { NextRequest, NextResponse } from "next/server";
import {
  allowStudioLogin,
  attachStudioSession,
  studioAuthConfigured,
  studioPasswordMatches,
  studioRequestIp,
  validStudioLoginOrigin,
} from "@/lib/danmu/studio-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function publicOrigin(request: NextRequest) {
  const configuredSiteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configuredSiteUrl) {
    try { return new URL(configuredSiteUrl).origin; }
    catch { /* Fall through to the request URL if configuration is invalid. */ }
  }
  return request.nextUrl.origin;
}

function loginRedirect(request: NextRequest, error?: "invalid" | "rate" | "unavailable") {
  const target = new URL("/danmu/studio/login", publicOrigin(request));
  if (error) target.searchParams.set("error", error);
  return NextResponse.redirect(target, 303);
}

function wantsJson(request: NextRequest) {
  return request.headers.get("accept")?.toLowerCase().includes("application/json") ?? false;
}

function loginError(request: NextRequest, error: "invalid" | "rate" | "unavailable", status: number) {
  if (wantsJson(request)) return NextResponse.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
  return loginRedirect(request, error);
}

export async function POST(request: NextRequest) {
  if (!validStudioLoginOrigin(request)) {
    return NextResponse.json({ error: "请求来源无效。" }, { status: 403 });
  }
  if (!studioAuthConfigured()) return loginError(request, "unavailable", 503);
  if (Number(request.headers.get("content-length") ?? 0) > 512) {
    return NextResponse.json({ error: "请求内容过大。" }, { status: 413 });
  }
  const contentType = request.headers.get("content-type")?.toLowerCase() ?? "";
  if (!contentType.startsWith("application/x-www-form-urlencoded") && !contentType.startsWith("multipart/form-data")) {
    return NextResponse.json({ error: "请求格式无效。" }, { status: 415 });
  }
  const ip = studioRequestIp(request);
  if (!allowStudioLogin(ip)) {
    if (wantsJson(request)) {
      return NextResponse.json(
        { error: "rate" },
        { status: 429, headers: { "Cache-Control": "no-store", "Retry-After": "900" } },
      );
    }
    const response = loginRedirect(request, "rate");
    response.headers.set("Retry-After", "900");
    return response;
  }
  const form = await request.formData();
  const password = form.get("password");
  if (typeof password !== "string" || !studioPasswordMatches(password)) {
    return loginError(request, "invalid", 401);
  }
  if (wantsJson(request)) return attachStudioSession(NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } }));
  return attachStudioSession(NextResponse.redirect(new URL("/danmu/studio", publicOrigin(request)), 303));
}
