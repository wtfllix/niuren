import "server-only";
import { getCommentAdminIdentity } from "@/lib/comment-admin";
// Reuse the existing issuer/audience/email checks. An admin who has signed in
// through an existing protected management page can use the same Access JWT.
export async function getVoiceAdminIdentity(headers:Headers) {
  const direct=await getCommentAdminIdentity(headers);
  if (direct || headers.has("cf-access-jwt-assertion")) return direct;
  const match=headers.get("cookie")?.match(/(?:^|;\s*)CF_Authorization=([^;]+)/);
  if (!match || match[1].length>8192) return null;
  let token:string;
  try {token=decodeURIComponent(match[1]);} catch {return null;}
  if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) return null;
  const authenticated=new Headers(headers);
  authenticated.set("cf-access-jwt-assertion",token);
  return getCommentAdminIdentity(authenticated);
}
