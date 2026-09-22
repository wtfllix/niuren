import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";

const COOKIE_NAME = "niuren_studio_session";
const SESSION_VERSION = "v1";
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;
const LOGIN_WINDOW_MS = 15 * 60 * 1_000;
const LOGIN_ATTEMPT_LIMIT = 8;
const MAX_LOGIN_BUCKETS = 5_000;

type LoginBucket = { attempts: number; startedAt: number };

declare global {
  var niurenStudioLoginLimits: Map<string, LoginBucket> | undefined;
}

const loginLimits = global.niurenStudioLoginLimits ?? new Map<string, LoginBucket>();
global.niurenStudioLoginLimits = loginLimits;

function configuredPassword() {
  return process.env.DANMU_STUDIO_PASSWORD?.trim() ?? "";
}

function sessionSecret() {
  const configured = (
    process.env.DANMU_STUDIO_SESSION_SECRET
    ?? process.env.BETTER_AUTH_SECRET
    ?? process.env.RATING_COOKIE_SECRET
    ?? ""
  ).trim();
  if (configured.length >= 32 && !configured.includes("replace-with")) return configured;
  if (process.env.NODE_ENV !== "production") return "development-only-studio-session-secret-2026";
  throw new Error("主播工作台会话密钥尚未配置。");
}

function digest(value: string) {
  return createHmac("sha256", sessionSecret()).update(value).digest();
}

function safeEqual(left: Buffer, right: Buffer) {
  return left.length === right.length && timingSafeEqual(left, right);
}

function passwordVersion() {
  return digest(`studio-password:${configuredPassword()}`).toString("base64url").slice(0, 16);
}

function sign(payload: string) {
  return digest(`studio-session:${payload}`).toString("base64url");
}

function cookieValue(headers: Headers) {
  const cookies = headers.get("cookie") ?? "";
  for (const entry of cookies.split(";")) {
    const separator = entry.indexOf("=");
    if (separator < 0 || entry.slice(0, separator).trim() !== COOKIE_NAME) continue;
    return entry.slice(separator + 1).trim();
  }
  return "";
}

export function studioAuthConfigured() {
  try {
    return Boolean(configuredPassword() && sessionSecret());
  } catch {
    return false;
  }
}

export function studioPasswordMatches(candidate: string) {
  const password = configuredPassword();
  if (!password || candidate.length > 128) return false;
  return safeEqual(digest(`studio-candidate:${candidate}`), digest(`studio-candidate:${password}`));
}

export function createStudioSessionValue(now = Date.now()) {
  if (!configuredPassword()) throw new Error("主播工作台密码尚未配置。");
  const expiresAt = Math.floor(now / 1_000) + SESSION_MAX_AGE_SECONDS;
  const payload = `${SESSION_VERSION}.${expiresAt}.${passwordVersion()}`;
  return `${payload}.${sign(payload)}`;
}

export function hasStudioSession(headers: Headers, now = Date.now()) {
  if (!studioAuthConfigured()) return false;
  const parts = cookieValue(headers).split(".");
  if (parts.length !== 4 || parts[0] !== SESSION_VERSION) return false;
  const expiresAt = Number(parts[1]);
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= Math.floor(now / 1_000)) return false;
  if (parts[2] !== passwordVersion() || !/^[A-Za-z0-9_-]{43}$/.test(parts[3] ?? "")) return false;
  return safeEqual(Buffer.from(parts[3]), Buffer.from(sign(parts.slice(0, 3).join("."))));
}

export function attachStudioSession(response: NextResponse) {
  response.cookies.set(COOKIE_NAME, createStudioSessionValue(), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: SESSION_MAX_AGE_SECONDS,
    path: "/",
    priority: "high",
  });
  return response;
}

export function studioRequestIp(request: NextRequest) {
  return (request.headers.get("x-real-ip") ?? "unknown").slice(0, 80);
}

export function allowStudioLogin(ip: string, now = Date.now()) {
  for (const [key, bucket] of loginLimits) {
    if (now - bucket.startedAt >= LOGIN_WINDOW_MS) loginLimits.delete(key);
  }
  const current = loginLimits.get(ip);
  if (!current) {
    if (loginLimits.size >= MAX_LOGIN_BUCKETS) return false;
    loginLimits.set(ip, { attempts: 1, startedAt: now });
    return true;
  }
  if (current.attempts >= LOGIN_ATTEMPT_LIMIT) return false;
  current.attempts += 1;
  return true;
}

export function validStudioLoginOrigin(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    const configuredOrigin = new URL(process.env.NEXT_PUBLIC_SITE_URL ?? request.nextUrl.origin).origin;
    if (origin === configuredOrigin) return true;
    return process.env.NODE_ENV !== "production" && origin === request.nextUrl.origin;
  } catch {
    return false;
  }
}

export const studioSessionCookieName = COOKIE_NAME;
