import "server-only";
import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { getDatabasePool } from "@/lib/database";

export type Announcement = {
  id: string;
  title: string;
  content: string;
  imageUrl: string | null;
  imageAlt: string | null;
  version: number;
  audience: "authenticated";
  startsAt: string | null;
  endsAt: string | null;
  isActive: boolean;
  requireAcknowledgement: boolean;
  createdAt: string;
  updatedAt: string;
};

export type AnnouncementInput = Pick<Announcement, "title" | "content" | "imageUrl" | "imageAlt" | "version" | "startsAt" | "endsAt" | "isActive"> & { id?: string };

export class AnnouncementError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

type Queryable = Pick<Pool | PoolClient, "query">;

const announcementColumns = `id,title,content,image_url AS "imageUrl",image_alt AS "imageAlt",version,audience,starts_at AS "startsAt",ends_at AS "endsAt",
  is_active AS "isActive",require_acknowledgement AS "requireAcknowledgement",
  created_at AS "createdAt",updated_at AS "updatedAt"`;

export const currentAnnouncementSql = `SELECT ${announcementColumns}
  FROM announcements announcement
  WHERE announcement.is_active=TRUE
    AND announcement.audience='authenticated'
    AND announcement.require_acknowledgement=TRUE
    AND (announcement.starts_at IS NULL OR announcement.starts_at<=NOW())
    AND (announcement.ends_at IS NULL OR announcement.ends_at>NOW())
    AND NOT EXISTS (
      SELECT 1 FROM announcement_acknowledgements acknowledgement
      WHERE acknowledgement.announcement_id=announcement.id
        AND acknowledgement.user_id=$1
        AND acknowledgement.version=announcement.version
    )
  ORDER BY announcement.starts_at DESC NULLS LAST,announcement.created_at DESC,announcement.id DESC
  LIMIT 1`;

function database() {
  const pool = getDatabasePool();
  if (!pool) throw new AnnouncementError("公告服务暂时不可用。", 503);
  return pool;
}

function serialize(row: Record<string, unknown>): Announcement {
  const timestamp = (value: unknown) => value instanceof Date ? value.toISOString() : typeof value === "string" ? value : null;
  return {
    id: String(row.id), title: String(row.title), content: String(row.content),
    imageUrl: typeof row.imageUrl === "string" ? row.imageUrl : null,
    imageAlt: typeof row.imageAlt === "string" ? row.imageAlt : null,
    version: Number(row.version),
    audience: "authenticated", startsAt: timestamp(row.startsAt), endsAt: timestamp(row.endsAt),
    isActive: Boolean(row.isActive), requireAcknowledgement: Boolean(row.requireAcknowledgement),
    createdAt: timestamp(row.createdAt)!, updatedAt: timestamp(row.updatedAt)!,
  };
}

export async function getCurrentAnnouncementForUser(userId: string, queryable: Queryable = database()) {
  const result = await queryable.query(currentAnnouncementSql, [userId]);
  return result.rows[0] ? serialize(result.rows[0]) : null;
}

export async function acknowledgeAnnouncement(userId: string, announcementId: string, version: number, queryable: Queryable = database()) {
  const result = await queryable.query<{ valid: boolean }>(
    `WITH eligible AS (
       SELECT id,version FROM announcements
       WHERE id=$1 AND version=$2 AND audience='authenticated' AND is_active=TRUE AND require_acknowledgement=TRUE
         AND (starts_at IS NULL OR starts_at<=NOW())
         AND (ends_at IS NULL OR ends_at>NOW())
     ), inserted AS (
       INSERT INTO announcement_acknowledgements (announcement_id,user_id,version)
       SELECT id,$3,version FROM eligible ON CONFLICT DO NOTHING RETURNING 1
     )
     SELECT EXISTS(SELECT 1 FROM eligible) AS valid`,
    [announcementId, version, userId],
  );
  if (!result.rows[0]?.valid) throw new AnnouncementError("公告不存在、版本已更新或已经失效。", 409);
  return { acknowledged: true };
}

export async function listAnnouncements(queryable: Queryable = database()) {
  const result = await queryable.query(`SELECT ${announcementColumns} FROM announcements ORDER BY created_at DESC,id DESC`);
  return result.rows.map(serialize);
}

export function isValidAnnouncementImageUrl(value: string | null) {
  return value === null || (
    /^\/images\/announcements\/[A-Za-z0-9][A-Za-z0-9._/-]*\.(?:avif|gif|jpe?g|png|webp)$/.test(value)
    && !value.includes("..")
    && !value.includes("//", 1)
  );
}

export async function saveAnnouncement(input: AnnouncementInput, queryable: Queryable = database()) {
  const imageUrl = input.imageUrl?.trim() || null;
  const imageAlt = imageUrl ? input.imageAlt?.trim() || null : null;
  if (!isValidAnnouncementImageUrl(imageUrl)) throw new AnnouncementError("公告图片必须使用 /images/announcements/ 下的安全图片路径。", 400);
  if (imageUrl && !imageAlt) throw new AnnouncementError("配置公告图片时必须填写图片说明。", 400);
  const values = [input.title.trim(), input.content.trim(), imageUrl, imageAlt, input.version, input.startsAt, input.endsAt, input.isActive];
  const result = input.id
    ? await queryable.query(
      `UPDATE announcements SET title=$1,content=$2,image_url=$3,image_alt=$4,version=$5,starts_at=$6,ends_at=$7,is_active=$8,
       audience='authenticated',require_acknowledgement=TRUE,updated_at=NOW() WHERE id=$9 RETURNING ${announcementColumns}`,
      [...values, input.id],
    )
    : await queryable.query(
      `INSERT INTO announcements (id,title,content,image_url,image_alt,version,audience,starts_at,ends_at,is_active,require_acknowledgement)
       VALUES ($9,$1,$2,$3,$4,$5,'authenticated',$6,$7,$8,TRUE) RETURNING ${announcementColumns}`,
      [...values, randomUUID()],
    );
  if (!result.rows[0]) throw new AnnouncementError("公告不存在。", 404);
  return serialize(result.rows[0]);
}
