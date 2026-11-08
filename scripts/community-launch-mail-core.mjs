import { createHash } from "node:crypto";

export const CAMPAIGN = "community-launch-2026-v1";
export const TEMPLATE_ID = 68868;
export const SUBJECT = "三千牛棚 | 小牛书正式上线啦！";
export const ROSTER_SQL = `SELECT id,email FROM (
  SELECT id,BTRIM(email) AS email,
    ROW_NUMBER() OVER (PARTITION BY LOWER(BTRIM(email)) ORDER BY id) AS email_rank
  FROM auth_users WHERE NOT banned AND "emailVerified" AND NULLIF(BTRIM(email),'') IS NOT NULL
) recipients WHERE email_rank=1 ORDER BY id`;
export const CLAIM_SQL = `UPDATE mail_campaign_deliveries SET status='sending',attempted_at=NOW()
  WHERE campaign_key=$1 AND user_id=(SELECT user_id FROM mail_campaign_deliveries
    WHERE campaign_key=$1 AND status='pending' ORDER BY created_at,user_id LIMIT 1 FOR UPDATE SKIP LOCKED)
  AND status='pending' RETURNING *`;
export const ELIGIBLE_SQL = `SELECT 1 FROM auth_users WHERE id=$1 AND BTRIM(email)=$2
  AND NOT banned AND "emailVerified"`;
export const INSERT_SQL = `INSERT INTO mail_campaign_deliveries
  (campaign_key,user_id,recipient_email,template_id,subject,template_data,status,message_id,request_id,attempted_at,accepted_at,send_status,deliver_status)
  VALUES ($1,$2,$3,$4,$5,'{}',$6,$7,$8,$9,$9,$10,$11)
  ON CONFLICT(campaign_key,user_id) DO NOTHING`;
const hash = (text) => createHash("sha256").update(text).digest("hex");
export function templateDigest(html, text) { return hash(html + "\0" + text); }
export function assertTemplate(template, expectedDigest) {
  if (template.TemplateStatus !== 0) throw new Error("通知模板未审核通过。");
  const html = Buffer.from(template.TemplateContent?.Html || "", "base64").toString("utf8");
  const text = Buffer.from(template.TemplateContent?.Text || "", "base64").toString("utf8");
  if (!html || /{{[\s\S]*?}}/.test(html + text)) throw new Error("通知模板为空或出现未配置变量。");
  if (templateDigest(html, text) !== expectedDigest) throw new Error("模板与已确认试发版本不一致。");
}
export function rosterDigest(users) {
  return hash(JSON.stringify(users.map(({ id, email }) => [id, email])));
}
export function validatePrior(prior) {
  if (!prior) throw new Error("缺少已确认的单封试发回执。");
  if (prior.templateId !== TEMPLATE_ID || prior.subject !== SUBJECT || !prior.MessageId
    || !prior.recipient || !Number.isFinite(Date.parse(prior.acceptedAt))
    || prior.sendStatus !== 0 || prior.deliverStatus !== 1) throw new Error("试发回执与通知活动不匹配。");
}
export function priorMatches(prior, email) {
  return prior.recipient.trim().toLowerCase() === email.trim().toLowerCase();
}
export function insertParams(user, prior) {
  const tested = priorMatches(prior, user.email);
  return [CAMPAIGN, user.id, user.email, TEMPLATE_ID, SUBJECT, tested ? "accepted" : "pending",
    tested ? prior.MessageId : null, tested ? prior.RequestId : null,
    tested ? new Date(prior.acceptedAt) : null, tested ? prior.sendStatus : null, tested ? prior.deliverStatus : null];
}
