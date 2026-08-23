import "server-only";
import { createRemoteJWKSet, jwtVerify } from "jose";

type CommentAdminIdentity = { email: string };

let cachedIssuer = "";
let cachedJwks: ReturnType<typeof createRemoteJWKSet> | null = null;

function accessIssuer() {
  const configured = process.env.CF_ACCESS_TEAM_DOMAIN?.trim();
  if (!configured) return null;
  try {
    const url = new URL(configured.startsWith("https://") ? configured : `https://${configured}`);
    if (url.protocol !== "https:" || !url.hostname.endsWith(".cloudflareaccess.com")) return null;
    return url.origin;
  } catch {
    return null;
  }
}

function allowedAdminEmails() {
  return new Set(
    (process.env.COMMENT_ADMIN_EMAILS ?? "")
      .split(",")
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean),
  );
}

export function commentAdminConfigured() {
  if (process.env.NODE_ENV !== "production") return true;
  const audience = process.env.CF_ACCESS_AUD?.trim() ?? "";
  const emails = [...allowedAdminEmails()];
  return Boolean(
    accessIssuer()
    && audience.length >= 16
    && !audience.includes("replace-with")
    && emails.length
    && emails.every((email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && !email.endsWith("@example.com")),
  );
}

export async function getCommentAdminIdentity(headers: Headers): Promise<CommentAdminIdentity | null> {
  if (process.env.NODE_ENV !== "production") return { email: "local-development" };
  const issuer = accessIssuer();
  const audience = process.env.CF_ACCESS_AUD?.trim();
  const allowedEmails = allowedAdminEmails();
  const token = headers.get("cf-access-jwt-assertion");
  if (!issuer || !audience || !allowedEmails.size || !token) return null;

  try {
    if (!cachedJwks || cachedIssuer !== issuer) {
      cachedIssuer = issuer;
      cachedJwks = createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`));
    }
    const { payload } = await jwtVerify(token, cachedJwks, { issuer, audience });
    const email = typeof payload.email === "string" ? payload.email.toLowerCase() : "";
    if (!allowedEmails.has(email)) return null;
    return { email };
  } catch {
    return null;
  }
}
