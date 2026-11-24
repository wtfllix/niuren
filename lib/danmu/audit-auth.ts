import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { NextResponse } from "next/server";

export const auditSessionCookieName = "niuren_danmu_audit_session";
export const AUDIT_SESSION_SECONDS = 30 * 24 * 60 * 60;
export const AUDIT_PASSWORD_MAX = 128;

function credentials() {
  const password = process.env.DANMU_AUDIT_PASSWORD;
  const secret = process.env.DANMU_AUDIT_SESSION_SECRET;
  if (!password?.trim() || password.length > AUDIT_PASSWORD_MAX || !secret || secret.trim().length < 32) return null;
  return { password, secret };
}

function hmac(secret: string, purpose: string, ...values: string[]) {
  return createHmac("sha256", secret).update(JSON.stringify([purpose, ...values])).digest();
}

function matchesSignature(value: string, expected: Buffer) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(value)) return false;
  return timingSafeEqual(Buffer.from(value), Buffer.from(expected.toString("base64url")));
}

export function auditAuthConfigured() {
  return credentials() !== null;
}

export function auditPasswordMatches(candidate: string) {
  const config = credentials();
  return Boolean(config && candidate.length <= AUDIT_PASSWORD_MAX && timingSafeEqual(
    hmac(config.secret, "audit-password", candidate),
    hmac(config.secret, "audit-password", config.password),
  ));
}

export function createAuditSessionValue(now = Date.now()) {
  const config = credentials();
  if (!config) throw new Error("Audit session unavailable");
  const payload = `v1.${Math.floor(now / 1000) + AUDIT_SESSION_SECONDS}`;
  return `${payload}.${hmac(config.secret, "audit-session", config.password, payload).toString("base64url")}`;
}

export function hasAuditSession(headers: Headers, now = Date.now()) {
  const config = credentials();
  if (!config) return false;
  const prefix = `${auditSessionCookieName}=`;
  const cookie = headers.get("cookie")?.split(";").map((entry) => entry.trim()).find((entry) => entry.startsWith(prefix));
  const parts = cookie?.slice(prefix.length).split(".");
  if (!parts || parts.length !== 3 || parts[0] !== "v1" || !/^\d{1,12}$/.test(parts[1])) return false;
  const remaining = Number(parts[1]) - Math.floor(now / 1000);
  if (remaining <= 0 || remaining > AUDIT_SESSION_SECONDS) return false;
  return matchesSignature(parts[2], hmac(config.secret, "audit-session", config.password, parts.slice(0, 2).join(".")));
}

export function setAuditSession(response: NextResponse, active: boolean) {
  response.cookies.set(auditSessionCookieName, active ? createAuditSessionValue() : "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: active ? AUDIT_SESSION_SECONDS : 0,
    path: "/",
  });
  return response;
}

export function signAuditSnapshot(...values: string[]) {
  const config = credentials();
  if (!config) throw new Error("Audit snapshot unavailable");
  return hmac(config.secret, "audit-history", config.password, ...values).toString("base64url");
}

export function validAuditSnapshot(signature: string, ...values: string[]) {
  const config = credentials();
  return Boolean(config && matchesSignature(signature, hmac(config.secret, "audit-history", config.password, ...values)));
}
