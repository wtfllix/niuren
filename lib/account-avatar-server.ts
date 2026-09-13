import "server-only";

import { randomBytes } from "node:crypto";
import sharp from "sharp";
import { getDatabasePool } from "@/lib/database";
import { AccountError, type AccountSession } from "@/lib/account-server";

export const MAX_AVATAR_UPLOAD_SIZE = 5 * 1024 * 1024;
const MAX_STORED_AVATAR_SIZE = 1024 * 1024;
const AVATAR_EDGE = 512;
const supportedTypes = new Set(["image/jpeg", "image/png", "image/webp", "image/avif"]);

function validSignature(bytes: Uint8Array, type: string) {
  if (type === "image/jpeg") return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (type === "image/png") return bytes.slice(0, 8).every((value, index) => value === [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a][index]);
  if (type === "image/webp") return new TextDecoder().decode(bytes.slice(0, 4)) === "RIFF" && new TextDecoder().decode(bytes.slice(8, 12)) === "WEBP";
  const brand = new TextDecoder().decode(bytes.slice(8, 12));
  return new TextDecoder().decode(bytes.slice(4, 8)) === "ftyp" && ["avif", "avis"].includes(brand);
}

export async function normalizeAccountAvatar(file: File) {
  if (!supportedTypes.has(file.type)) throw new AccountError("只支持 JPG、PNG、WebP 或 AVIF 图片。");
  if (!file.size || file.size > MAX_AVATAR_UPLOAD_SIZE) throw new AccountError("头像图片不能超过 5MB。", 413);
  const input = new Uint8Array(await file.arrayBuffer());
  if (!validSignature(input, file.type)) throw new AccountError("图片内容与文件格式不匹配。");
  try {
    const image = sharp(input, { failOn: "error", limitInputPixels: 40_000_000 });
    const metadata = await image.metadata();
    if (!metadata.width || !metadata.height || metadata.width < 64 || metadata.height < 64) throw new AccountError("头像图片至少需要 64×64 像素。");
    if ((metadata.pages ?? 1) > 1) throw new AccountError("暂不支持动态头像。");
    const data = await image
      .rotate()
      .resize(AVATAR_EDGE, AVATAR_EDGE, { fit: "cover", position: "centre" })
      .webp({ quality: 86, effort: 4 })
      .toBuffer();
    if (!data.length || data.length > MAX_STORED_AVATAR_SIZE) throw new AccountError("处理后的头像仍然过大，请换一张图片。", 413);
    return data;
  } catch (error) {
    if (error instanceof AccountError) throw error;
    throw new AccountError("无法读取这张图片，请换一张后重试。");
  }
}

export async function saveAccountAvatar(session: AccountSession, data: Buffer) {
  const pool = getDatabasePool()!;
  const client = await pool.connect();
  const version = randomBytes(16).toString("hex");
  const avatarUrl = `/api/account/avatar/${version}`;
  try {
    await client.query("BEGIN");
    const account = await client.query(
      `SELECT account.id FROM auth_users account JOIN auth_sessions session ON session."userId"=account.id
       WHERE account.id=$1 AND session.id=$2 AND session."expiresAt">NOW() AND NOT account.banned FOR UPDATE OF account`,
      [session.user.id, session.session.id],
    );
    if (!account.rowCount) throw new AccountError("登录已失效，请重新登录。", 401);
    await client.query(
      `INSERT INTO auth_user_avatars (user_id,version,mime_type,image_data,updated_at)
       VALUES ($1,$2,'image/webp',$3,NOW())
       ON CONFLICT (user_id) DO UPDATE SET version=EXCLUDED.version,mime_type=EXCLUDED.mime_type,image_data=EXCLUDED.image_data,updated_at=NOW()`,
      [session.user.id, version, data],
    );
    await client.query('UPDATE auth_users SET image=$2,"updatedAt"=NOW() WHERE id=$1', [session.user.id, avatarUrl]);
    await client.query("INSERT INTO auth_audit_events (action,user_id,actor) VALUES ('avatar-update',$1,$1)", [session.user.id]);
    await client.query("COMMIT");
    return { avatarUrl };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function readAccountAvatar(version: string) {
  const result = await getDatabasePool()!.query<{ mime_type: string; image_data: Buffer }>(
    "SELECT mime_type,image_data FROM auth_user_avatars WHERE version=$1",
    [version],
  );
  return result.rows[0] ?? null;
}
