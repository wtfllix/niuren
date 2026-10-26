import "server-only";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { SignJWT } from "jose";
import type { AccountSession } from "@/lib/account-server";

export function communityConfig() {
  const value = process.env.COMMUNITY_URL?.trim();
  const secret = process.env.COMMUNITY_SSO_SECRET?.trim();
  const site = process.env.BETTER_AUTH_URL?.trim();
  if (!value || !secret || secret.length < 32 || !site) return null;
  const community = new URL(value);
  const issuer = new URL(site);
  for (const url of [community, issuer]) {
    if (url.username || url.password || url.search || url.hash || url.pathname !== "/") throw new Error("SSO URLs must be origins");
    if (url.protocol !== "https:" && !(process.env.NODE_ENV !== "production" && ["localhost", "127.0.0.1"].includes(url.hostname) && url.protocol === "http:")) throw new Error("SSO requires HTTPS");
  }
  if (community.origin === issuer.origin) throw new Error("Community requires its own origin");
  return { origin: community.origin, issuer: issuer.origin, secret };
}

export function validCommunityState(state: unknown): state is string {
  return typeof state === "string" && /^[a-f0-9]{64}$/.test(state);
}

export function authorizedCommunityBackend(authorization: string | null, secret: string) {
  const actual = Buffer.from(authorization || "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export async function communityTicket(session: AccountSession, state: string, config: NonNullable<ReturnType<typeof communityConfig>>) {
  if (!validCommunityState(state)) throw new Error("Invalid SSO state");
  return new SignJWT({ sid: session.session.id, name: session.user.name, state })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuer(config.issuer).setAudience(config.origin).setSubject(session.user.id)
    .setJti(randomUUID()).setIssuedAt().setExpirationTime("60s")
    .sign(new TextEncoder().encode(config.secret));
}
