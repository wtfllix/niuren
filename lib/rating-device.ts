import "server-only";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";

const COOKIE_NAME = "niuren_rating_device";
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{32,64}$/;

function cookieSecret() {
  const configured = process.env.RATING_COOKIE_SECRET;
  if (configured && configured.length >= 32) return configured;
  if (process.env.NODE_ENV !== "production") return "development-only-rating-secret-2026";
  throw new Error("评分 Cookie 密钥尚未配置。");
}

function signature(token: string) {
  return createHmac("sha256", cookieSecret()).update(token).digest("base64url");
}

function validCookie(value: string | undefined) {
  if (!value) return null;
  const [token, providedSignature] = value.split(".");
  if (!TOKEN_PATTERN.test(token ?? "") || !providedSignature) return null;
  const expectedSignature = signature(token);
  const provided = Buffer.from(providedSignature);
  const expected = Buffer.from(expectedSignature);
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) return null;
  return token;
}

export function ratingDevice(request: NextRequest) {
  const existingToken = validCookie(request.cookies.get(COOKIE_NAME)?.value);
  const token = existingToken ?? randomBytes(24).toString("base64url");
  return {
    deviceHash: createHash("sha256").update(token).digest("hex"),
    cookieValue: `${token}.${signature(token)}`,
    shouldSetCookie: !existingToken,
  };
}

export function newRatingDevice() {
  const token = randomBytes(24).toString("base64url");
  return {
    deviceHash: createHash("sha256").update(token).digest("hex"),
    cookieValue: `${token}.${signature(token)}`,
    shouldSetCookie: true,
  };
}

export function attachRatingCookie(
  response: NextResponse,
  device: ReturnType<typeof ratingDevice>,
) {
  if (!device.shouldSetCookie) return response;
  response.cookies.set(COOKIE_NAME, device.cookieValue, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 60 * 60 * 24 * 365,
    path: "/",
  });
  return response;
}
