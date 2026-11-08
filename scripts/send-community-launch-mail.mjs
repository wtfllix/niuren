import pg from "pg";
import { readFile } from "node:fs/promises";
import { callSes, required } from "./tencent-ses.mjs";
import {
  CAMPAIGN, TEMPLATE_ID, SUBJECT, ROSTER_SQL, CLAIM_SQL, ELIGIBLE_SQL, INSERT_SQL,
  assertTemplate, rosterDigest, validatePrior, priorMatches, insertParams,
} from "./community-launch-mail-core.mjs";

const mode = process.argv[2] || "dry-run";
if (!["dry-run", "send", "status"].includes(mode)) throw new Error("Use dry-run, send, or status");
const migration = await readFile(new URL("../deploy/postgres/032-mail-campaign-deliveries.sql", import.meta.url), "utf8");
const expectedTemplate = required("NIUREN_MAIL_TEMPLATE_DIGEST");
const prior = JSON.parse(required("NIUREN_MAIL_PRIOR_RECEIPT"));
validatePrior(prior);
const pool = new pg.Pool({connectionString: required("DATABASE_URL"), connectionTimeoutMillis: 8000, max: 1,
  ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: true } : undefined});
const db = await pool.connect();
const output = (value) => console.log(JSON.stringify(value));
const pause = () => new Promise((resolve) => setTimeout(resolve, 250));
let locked = false;
const summary = async () => (await db.query(`SELECT status,COUNT(*)::integer AS count
  FROM mail_campaign_deliveries WHERE campaign_key=$1 GROUP BY status ORDER BY status`, [CAMPAIGN])).rows;
try {
  if (mode === "status") {
    const jobs = (await db.query(`SELECT user_id,recipient_email,message_id,accepted_at FROM mail_campaign_deliveries
      WHERE campaign_key=$1 AND status='accepted' AND (deliver_status IS NULL OR deliver_status IN (0,8)) ORDER BY accepted_at`, [CAMPAIGN])).rows;
    for (const job of jobs) {
      const result = await callSes("GetSendEmailStatus", {RequestDate:job.accepted_at.toISOString().slice(0,10),
        MessageId:job.message_id, ToEmailAddress:job.recipient_email, Offset:0, Limit:1});
      const item = result.EmailStatusList?.find((x) => x.MessageId === job.message_id);
      if (item) await db.query(`UPDATE mail_campaign_deliveries SET send_status=$3,deliver_status=$4,
        error_message=$5,delivery_checked_at=NOW() WHERE campaign_key=$1 AND user_id=$2`,
      [CAMPAIGN,job.user_id,item.SendStatus,item.DeliverStatus,item.DeliverMessage || null]);
      await pause();
    }
    output({event:"delivery-summary",statuses:await summary(),delivery:(await db.query(`SELECT send_status,deliver_status,COUNT(*)::integer AS count
      FROM mail_campaign_deliveries WHERE campaign_key=$1 AND status='accepted' GROUP BY send_status,deliver_status`,[CAMPAIGN])).rows});
  } else {
    required("TENCENT_SES_FROM");
    assertTemplate(await callSes("GetEmailTemplate",{TemplateID:TEMPLATE_ID}),expectedTemplate);
    await db.query("BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
    let users, existing, counts;
    try {
      users = (await db.query(ROSTER_SQL)).rows;
      counts = (await db.query(`SELECT COUNT(*)::integer AS registered,
        COUNT(*) FILTER (WHERE banned)::integer AS banned,
        COUNT(*) FILTER (WHERE NOT banned AND NOT "emailVerified")::integer AS unverified,
        COUNT(*) FILTER (WHERE NOT banned AND "emailVerified" AND NULLIF(BTRIM(email),'') IS NOT NULL)::integer AS eligible_accounts
        FROM auth_users`)).rows[0];
      const exists = (await db.query("SELECT to_regclass('public.mail_campaign_deliveries') AS relation")).rows[0].relation;
      existing = exists ? (await db.query("SELECT * FROM mail_campaign_deliveries WHERE campaign_key=$1",[CAMPAIGN])).rows : [];
      await db.query("COMMIT");
    } catch (error) { await db.query("ROLLBACK"); throw error; }
    if (users.some((u) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(u.email))) throw new Error("收件名单存在异常邮箱，需要先核对。");
    if (existing.some((j) => j.template_id !== TEMPLATE_ID || j.subject !== SUBJECT || JSON.stringify(j.template_data) !== "{}")) throw new Error("活动记录与当前模板不一致。");
    const byId = new Map(existing.map((j) => [j.user_id,j]));
    const processedEmails = new Set(existing.filter((j) => j.status !== "pending").map((j) => j.recipient_email.toLowerCase()));
    const alreadyProcessed = users.filter((u) => priorMatches(prior,u.email) || (byId.has(u.id) && byId.get(u.id).status !== "pending") || processedEmails.has(u.email.toLowerCase())).length;
    const digest = rosterDigest(users);
    output({event:"preflight",mode,campaign:CAMPAIGN,templateId:TEMPLATE_ID,subject:SUBJECT,...counts,
      recipients:users.length,duplicateEmails:counts.eligible_accounts-users.length,alreadyProcessed,toSend:users.length-alreadyProcessed,
      testRecipientMatched:users.some((u)=>priorMatches(prior,u.email)),rosterDigest:digest,templateDigest:expectedTemplate,checkedAt:new Date().toISOString()});
    if (mode === "send") {
      if (required("NIUREN_MAIL_ROSTER_DIGEST") !== digest) throw new Error("收件名单与已确认预检不一致，请重新核对。");
      locked = (await db.query("SELECT pg_try_advisory_lock(hashtext($1)) AS locked",[CAMPAIGN])).rows[0].locked;
      if (!locked) throw new Error("另一个进程正在处理此通知。");
      await db.query(migration);
      await db.query("UPDATE mail_campaign_deliveries SET status='unknown',error_code='INTERRUPTED' WHERE campaign_key=$1 AND status='sending'",[CAMPAIGN]);
      await db.query("BEGIN");
      try {
        for (const user of users) await db.query(INSERT_SQL,insertParams(user,prior));
        await db.query("COMMIT");
      } catch(error) {await db.query("ROLLBACK");throw error;}
      const currentIds = new Set(users.map((u)=>u.id));
      let accepted=0, skipped=0, failed=0;
      while (true) {
        const job = (await db.query(CLAIM_SQL,[CAMPAIGN])).rows[0];
        if (!job) break;
        const duplicate = await db.query(`SELECT 1 FROM mail_campaign_deliveries WHERE campaign_key=$1
          AND user_id<>$2 AND LOWER(recipient_email)=LOWER($3) AND status IN ('accepted','sending','unknown','failed') LIMIT 1`,[CAMPAIGN,job.user_id,job.recipient_email]);
        if (!currentIds.has(job.user_id) || duplicate.rowCount || priorMatches(prior,job.recipient_email)
          || !(await db.query(ELIGIBLE_SQL,[job.user_id,job.recipient_email])).rowCount) {
          await db.query("UPDATE mail_campaign_deliveries SET status='skipped',error_code='ACCOUNT_CHANGED_OR_DUPLICATE' WHERE campaign_key=$1 AND user_id=$2",[CAMPAIGN,job.user_id]);
          skipped++; continue;
        }
        let result;
        try {
          result=await callSes("SendEmail",{FromEmailAddress:required("TENCENT_SES_FROM"),Destination:[job.recipient_email],
            Subject:job.subject,Template:{TemplateID:job.template_id,TemplateData:JSON.stringify(job.template_data)}});
          if (!result.MessageId) throw new Error("Missing MessageId");
        } catch(error) {
          const status=error.rejected ? "failed" : "unknown";
          await db.query(`UPDATE mail_campaign_deliveries SET status=$3,error_code=$4,request_id=$5
            WHERE campaign_key=$1 AND user_id=$2`,[CAMPAIGN,job.user_id,status,error.code||"NETWORK_ERROR",error.requestId||null]);
          output({event:"send-error",status,code:error.code||"NETWORK_ERROR"});
          if (status==="unknown" || !["FailedOperation.EmailAddrInBlacklist","FailedOperation.IncorrectEmail"].includes(error.code)) throw new Error("发送已停止，请核对回执；已处理收件人不会自动重发。");
          failed++; await pause(); continue;
        }
        await db.query(`UPDATE mail_campaign_deliveries SET status='accepted',message_id=$3,request_id=$4,accepted_at=NOW()
          WHERE campaign_key=$1 AND user_id=$2`,[CAMPAIGN,job.user_id,result.MessageId,result.RequestId]);
        accepted++;
        if(accepted%25===0) output({event:"send-progress",accepted,failed,skipped});
        await pause();
      }
      output({event:"send-complete",acceptedThisRun:accepted,failed,skipped,statuses:await summary()});
    }
  }
} catch(error) {
  output({event:"stopped",mode,code:error.code||"CAMPAIGN_ERROR",message:error.rejected?"腾讯云拒绝请求，请核对服务配置。":String(error.message)});
  process.exitCode=1;
} finally {
  if (locked) await db.query("SELECT pg_advisory_unlock(hashtext($1))",[CAMPAIGN]);
  db.release(); await pool.end();
}
