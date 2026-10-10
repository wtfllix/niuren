import pg from "pg";
import { readFile } from "node:fs/promises";
import {
  CAMPAIGN, TOURNAMENT, TEMPLATE_ID, SUBJECT, assertWindow, buildMailData,
  approvedVariables, selectVariables, required, callSes, sendFailureStatus,
} from "./shanghai-group-mail-core.mjs";

const mode = process.argv[2] || "dry-run";
if (!["dry-run", "send", "status"].includes(mode)) throw new Error("Use dry-run, send, or status");
const migration = await readFile(new URL("../deploy/postgres/032-mail-campaign-deliveries.sql", import.meta.url), "utf8");
const prior = JSON.parse(process.env.NIUREN_MAIL_PRIOR_RECEIPT || "null");
if (prior && (prior.templateId !== TEMPLATE_ID || prior.subject !== SUBJECT || !prior.MessageId)) throw new Error("Invalid prior test receipt");
const pool = new pg.Pool({
  connectionString: required("DATABASE_URL"), connectionTimeoutMillis: 8000, max: 1,
  ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: true } : undefined,
});
const db = await pool.connect();
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let locked = false;
const output = (value) => console.log(JSON.stringify(value));

async function meta() {
  return (await db.query(`SELECT t.status,NOW() AS now,stage.prediction_open_at,stage.prediction_lock_at,stage.status AS configured_status,
    (SELECT COUNT(*)::integer FROM tournament_groups WHERE tournament_id=t.id) AS groups,
    (SELECT COUNT(*)::integer FROM group_results WHERE tournament_id=t.id) AS results,
    (SELECT MAX(updated_at) FROM group_results WHERE tournament_id=t.id) AS result_updated_at,
    (SELECT COUNT(*)::integer FROM knockout_results WHERE tournament_id=t.id) AS knockout_results
    FROM tournaments t JOIN prediction_stages stage ON stage.tournament_id=t.id AND stage.stage='quarterfinal' WHERE t.id=$1`, [TOURNAMENT])).rows[0];
}

async function summary() {
  return (await db.query(`SELECT status,COUNT(*)::integer AS count FROM mail_campaign_deliveries
    WHERE campaign_key=$1 GROUP BY status ORDER BY status`, [CAMPAIGN])).rows;
}

async function checkDelivery() {
  const rows = (await db.query(`SELECT user_id,recipient_email,message_id,accepted_at FROM mail_campaign_deliveries
    WHERE campaign_key=$1 AND status='accepted' AND (deliver_status IS NULL OR deliver_status IN (0,8))
    ORDER BY accepted_at`, [CAMPAIGN])).rows;
  let checked = 0;
  for (const row of rows) {
    try {
      const status = await callSes("GetSendEmailStatus", {
        RequestDate: row.accepted_at.toISOString().slice(0, 10), MessageId: row.message_id,
        ToEmailAddress: row.recipient_email, Offset: 0, Limit: 1,
      });
      const item = status.EmailStatusList?.find((item) => item.MessageId === row.message_id);
      if (item) {
        await db.query(`UPDATE mail_campaign_deliveries SET send_status=$3,deliver_status=$4,
          error_message=$5,delivery_checked_at=NOW() WHERE campaign_key=$1 AND user_id=$2`,
        [CAMPAIGN, row.user_id, item.SendStatus, item.DeliverStatus, item.DeliverMessage || null]);
        checked++;
      }
    } catch (error) { output({ event: "status-query-error", code: error.code || "NETWORK_ERROR" }); }
    if (checked && checked % 50 === 0) output({ event: "delivery-progress", checked });
    await pause(200);
  }
  return (await db.query(`SELECT send_status,deliver_status,COUNT(*)::integer AS count FROM mail_campaign_deliveries
    WHERE campaign_key=$1 AND status='accepted' GROUP BY send_status,deliver_status ORDER BY deliver_status`, [CAMPAIGN])).rows;
}

try {
  if (mode === "status") {
    output({ event: "delivery-summary", campaign: CAMPAIGN, statuses: await summary(), delivery: await checkDelivery() });
  } else {
    const variables = approvedVariables(await callSes("GetEmailTemplate", { TemplateID: TEMPLATE_ID }));
    const exists = (await db.query("SELECT to_regclass('public.mail_campaign_deliveries') AS relation")).rows[0].relation;
    const previous = exists ? (await db.query("SELECT user_id,status FROM mail_campaign_deliveries WHERE campaign_key=$1", [CAMPAIGN])).rows : [];
    const sentIds = new Set(previous.filter((row) => row.status !== "pending").map((row) => row.user_id));
    await db.query("BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
    let snapshot, users, results, seeds, predictions, playoff;
    try {
      snapshot = await meta();
      users = (await db.query(`SELECT u.id,u.name,u.email,s.group_score,s.total_score FROM auth_users u
        LEFT JOIN user_event_scores s ON s.user_id=u.id AND s.tournament_id=$1
        WHERE NOT u.banned AND u."emailVerified" AND NULLIF(BTRIM(u.email),'') IS NOT NULL
        AND EXISTS(SELECT 1 FROM group_predictions p WHERE p.user_id=u.id AND p.tournament_id=$1) ORDER BY u.id`, [TOURNAMENT])).rows;
      results = (await db.query(`SELECT group_id AS "groupId",undefeated_qualified_team_id AS "undefeatedQualifiedTeamId",
        second_qualified_team_id AS "secondQualifiedTeamId" FROM group_results WHERE tournament_id=$1`, [TOURNAMENT])).rows;
      seeds = Object.fromEntries((await db.query("SELECT slot_key,team_id FROM playoff_bracket_seeds WHERE tournament_id=$1", [TOURNAMENT])).rows.map((row) => [row.slot_key, row.team_id]));
      predictions = (await db.query(`SELECT user_id,group_id AS "groupId",undefeated_team_id AS "undefeatedTeamId",
        qualified_team_id AS "qualifiedTeamId" FROM group_predictions WHERE tournament_id=$1`, [TOURNAMENT])).rows;
      playoff = (await db.query("SELECT user_id,match_key,winner_team_id FROM playoff_match_predictions WHERE tournament_id=$1", [TOURNAMENT])).rows;
      await db.query("COMMIT");
    } catch (error) { await db.query("ROLLBACK"); throw error; }
    assertWindow(snapshot, seeds);
    const targetCounts = {}, playoffCounts = {};
    const jobs = users.map((user) => {
      const picks = Object.fromEntries(playoff.filter((row) => row.user_id === user.id).map((row) => [row.match_key, row.winner_team_id]));
      const mail = buildMailData(user, predictions.filter((row) => row.user_id === user.id), results, seeds, picks, snapshot.prediction_lock_at);
      targetCounts[mail.target] = (targetCounts[mail.target] || 0) + 1;
      playoffCounts[mail.playoffState] = (playoffCounts[mail.playoffState] || 0) + 1;
      return { user, data: selectVariables(mail.data, variables) };
    });
    const alreadySent = jobs.filter(({ user }) => sentIds.has(user.id) || user.email === prior?.recipient).length;
    output({ event: "preflight", campaign: CAMPAIGN, mode, templateId: TEMPLATE_ID, subject: SUBJECT,
      recipients: jobs.length, alreadySent, toSend: jobs.length - alreadySent, targetCounts, playoffCounts,
      deadline: snapshot.prediction_lock_at, checkedAt: snapshot.now });
    if (mode === "send") {
      locked = (await db.query("SELECT pg_try_advisory_lock(hashtext($1)) AS locked", [CAMPAIGN])).rows[0].locked;
      if (!locked) throw new Error("另一个进程正在处理这个通知任务。");
      await db.query(migration);
      // Only the lock owner can mark an interrupted attempt as uncertain.
      await db.query("UPDATE mail_campaign_deliveries SET status='unknown',error_code='INTERRUPTED' WHERE campaign_key=$1 AND status='sending'", [CAMPAIGN]);
      await db.query("BEGIN");
      try {
        for (const { user, data } of jobs) {
          const wasTested = prior?.recipient === user.email;
          await db.query(`INSERT INTO mail_campaign_deliveries
            (campaign_key,user_id,recipient_email,template_id,subject,template_data,status,message_id,request_id,attempted_at,accepted_at)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10) ON CONFLICT(campaign_key,user_id) DO NOTHING`,
          [CAMPAIGN, user.id, user.email, TEMPLATE_ID, SUBJECT, JSON.stringify(data), wasTested ? "accepted" : "pending",
            wasTested ? prior.MessageId : null, wasTested ? prior.RequestId : null, wasTested ? new Date(prior.sentAt) : null]);
        }
        await db.query("COMMIT");
      } catch (error) { await db.query("ROLLBACK"); throw error; }
      let accepted = 0, failed = 0, unknown = 0, skipped = 0;
      while (true) {
        const current = await meta();
        assertWindow(current, seeds);
        if (current.result_updated_at.getTime() !== snapshot.result_updated_at.getTime()
          || current.prediction_lock_at.getTime() !== snapshot.prediction_lock_at.getTime()) throw new Error("赛果或截止时间已改变，请重新核对任务。");
        const job = (await db.query(`UPDATE mail_campaign_deliveries SET status='sending',attempted_at=NOW()
          WHERE campaign_key=$1 AND user_id=(SELECT user_id FROM mail_campaign_deliveries
            WHERE campaign_key=$1 AND status='pending' ORDER BY created_at,user_id LIMIT 1 FOR UPDATE SKIP LOCKED)
          AND status='pending' RETURNING *`, [CAMPAIGN])).rows[0];
        if (!job) break;
        const eligible = await db.query(`SELECT 1 FROM auth_users WHERE id=$1 AND email=$2 AND NOT banned AND "emailVerified"
          AND EXISTS(SELECT 1 FROM group_predictions WHERE user_id=$1 AND tournament_id=$3)`, [job.user_id, job.recipient_email, TOURNAMENT]);
        if (!eligible.rowCount) {
          await db.query("UPDATE mail_campaign_deliveries SET status='skipped',error_code='ACCOUNT_CHANGED' WHERE campaign_key=$1 AND user_id=$2", [CAMPAIGN, job.user_id]);
          skipped++; continue;
        }
        let result;
        try {
          result = await callSes("SendEmail", {
            FromEmailAddress: required("TENCENT_SES_FROM"), Destination: [job.recipient_email], Subject: job.subject,
            Template: { TemplateID: job.template_id, TemplateData: JSON.stringify(job.template_data) },
          });
          if (!result.MessageId) throw new Error("SendEmail returned no MessageId");
        } catch (error) {
          const status = sendFailureStatus(error);
          await db.query(`UPDATE mail_campaign_deliveries SET status=$3,error_code=$4,error_message=$5,request_id=$6
            WHERE campaign_key=$1 AND user_id=$2`, [CAMPAIGN, job.user_id, status, error.code || "NETWORK_ERROR", String(error.message), error.requestId || null]);
          if (status === "failed") failed++; else unknown++;
          output({ event: "send-error", status, code: error.code || "NETWORK_ERROR" });
          if (status === "unknown" || !["FailedOperation.EmailAddrInBlacklist", "FailedOperation.IncorrectEmail"].includes(error.code)) throw new Error("发信出现需核对的错误，任务已停止，已发送者不会重发。");
          await pause(200); continue;
        }
        // A DB error here leaves 'sending'; a later run converts it to 'unknown', never re-sends it.
        await db.query(`UPDATE mail_campaign_deliveries SET status='accepted',message_id=$3,request_id=$4,accepted_at=NOW()
          WHERE campaign_key=$1 AND user_id=$2`, [CAMPAIGN, job.user_id, result.MessageId, result.RequestId]);
        accepted++;
        if (accepted % 25 === 0) output({ event: "send-progress", accepted, failed, unknown, skipped });
        await pause(200);
      }
      output({ event: "send-complete", acceptedThisRun: accepted, failed, unknown, skipped, statuses: await summary() });
    }
  }
} catch (error) {
  output({ event: "stopped", mode, code: error.code || "CAMPAIGN_ERROR", message: String(error.message) });
  process.exitCode = 1;
} finally {
  if (locked) await db.query("SELECT pg_advisory_unlock(hashtext($1))", [CAMPAIGN]);
  db.release();
  await pool.end();
}
