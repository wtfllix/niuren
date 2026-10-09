import { createHash,randomBytes,timingSafeEqual } from "node:crypto";
export function newManageToken() {return randomBytes(32).toString("base64url");}
export function manageTokenHash(token: string | undefined) {
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  return createHash("sha256").update("voice-manage:"+token).digest("hex");
}
export function matchingHash(a: string | null,b: string | null) {
  if (!a || !b || !/^[a-f0-9]{64}$/.test(a) || !/^[a-f0-9]{64}$/.test(b)) return false;
  return timingSafeEqual(Buffer.from(a,"hex"),Buffer.from(b,"hex"));
}
