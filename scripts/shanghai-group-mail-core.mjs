import { createHash, createHmac } from "node:crypto";
import { calculateGroupPredictionScore } from "../lib/prediction-scoring.ts";
import { validateCompleteBracket } from "../lib/shanghai-playoff-bracket.ts";

export const CAMPAIGN = "shanghai-2026-group-results-v1";
export const TOURNAMENT = "champions-shanghai-2026";
export const TEMPLATE_ID = 62782;
export const SUBJECT = "三千牛棚 | 快来参加淘汰赛竞猜！";

export function assertWindow(meta, seeds) {
  if (!meta || meta.status !== "published" || meta.groups !== 4 || meta.results !== 4
    || Object.keys(seeds).length !== 8 || meta.knockout_results !== 0) {
    throw new Error("小组赛结果通知的赛事数据尚未齐备或已进入后续计分阶段。");
  }
  if (meta.configured_status === "upcoming" || !meta.prediction_open_at || !meta.prediction_lock_at
    || meta.now < meta.prediction_open_at || meta.now >= meta.prediction_lock_at) {
    throw new Error("淘汰赛预测窗口未开放或已经截止。");
  }
}

export function buildMailData(user, predictions, results, seeds, picks, deadline) {
  if (!predictions.length) throw new Error("收件人没有小组赛预测。");
  const score = predictions.reduce((sum, prediction) => {
    const result = results.find((item) => item.groupId === prediction.groupId);
    if (!result) throw new Error("缺少小组赛果。");
    return sum + calculateGroupPredictionScore(prediction, result).score;
  }, 0);
  if (user.group_score !== score || user.total_score !== score) throw new Error("缓存积分与实际预测不一致。");
  let playoffState = "empty";
  if (Object.keys(picks).length) {
    try { validateCompleteBracket({ seeds, picks }); playoffState = "complete"; }
    catch { playoffState = "partial"; }
  }
  const target = score < 10 ? 10 : 18;
  const progress = Math.min(100, Math.max(0, Math.floor(score / target * 100)));
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Shanghai", year: "numeric", month: "numeric", day: "numeric",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(deadline).map((part) => [part.type, part.value]));
  const escape = (value) => String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);
  const data = {
    username: escape(user.name?.trim() || "小牛崽"), group_score: String(score), total_score: String(score),
    target_score: String(target), coin_target_name: target === 10 ? "上海冠军赛银币" : "上海冠军赛金币",
    progress_percent: String(progress), progress_remaining_percent: String(100 - progress),
    coin_progress_text: target === 10 ? `距离银币积分门槛还差 ${target - score} 分`
      : `已达到银币积分门槛，距离金币还差 ${target - score} 分`,
    playoff_deadline: `${parts.year} 年 ${parts.month} 月 ${parts.day} 日 ${parts.hour}:${parts.minute}`,
    playoff_heading: playoffState === "complete" ? "淘汰赛预测已提交" : playoffState === "partial" ? "继续完成淘汰赛预测" : "淘汰赛预测现已开启",
    playoff_description: playoffState === "complete" ? "截止前仍可检查和修改你的预测" : playoffState === "partial" ? "完成整张对阵表，保存你的预测" : "预测谁能走到最后",
    playoff_button_text: playoffState === "complete" ? "查看我的淘汰赛预测" : playoffState === "partial" ? "继续填写淘汰赛预测" : "参与淘汰赛预测",
    preheader: "小组赛竞猜结果出炉！查看你的硬币进度，淘汰赛预测开放中。",
  };
  return { data, score, target, playoffState };
}

export function approvedVariables(template) {
  if (template.TemplateStatus !== 0) throw new Error("邮件模板审核尚未通过。");
  const source = [template.TemplateContent.Html, template.TemplateContent.Text].filter(Boolean)
    .map((part) => Buffer.from(part, "base64").toString("utf8")).join("\n");
  const variables = [...new Set([...source.matchAll(/{{\s*([^{}]+?)\s*}}/g)].map((match) => match[1]))];
  if (!variables.length) throw new Error("模板没有可识别变量。");
  return variables;
}

export function selectVariables(data, variables) {
  return Object.fromEntries(variables.map((key) => {
    if (!(key in data)) throw new Error(`模板变量没有对应数据：${key}`);
    return [key, data[key]];
  }));
}

export function required(name) {
  const value = process.env[name]?.trim();
  if (!value || value.includes("replace-with")) throw new Error(`Missing ${name}`);
  return value;
}

export function authorization(payload, timestamp, secretId, secretKey) {
  const hash = (value) => createHash("sha256").update(value).digest("hex");
  const hmac = (key, value) => createHmac("sha256", key).update(value).digest();
  const date = new Date(timestamp * 1000).toISOString().slice(0, 10);
  const scope = `${date}/ses/tc3_request`;
  const canonical = `POST\n/\n\ncontent-type:application/json; charset=utf-8\nhost:ses.tencentcloudapi.com\n\ncontent-type;host\n${hash(payload)}`;
  const key = hmac(hmac(hmac("TC3" + secretKey, date), "ses"), "tc3_request");
  const signature = hmac(key, `TC3-HMAC-SHA256\n${timestamp}\n${scope}\n${hash(canonical)}`).toString("hex");
  return `TC3-HMAC-SHA256 Credential=${secretId}/${scope}, SignedHeaders=content-type;host, Signature=${signature}`;
}

// No automatic HTTP retries: a timeout after SendEmail can mean the mail was accepted.
export async function callSes(action, params) {
  const body = JSON.stringify(params);
  const timestamp = Math.floor(Date.now() / 1000);
  const response = await fetch("https://ses.tencentcloudapi.com/", {
    method: "POST", body, signal: AbortSignal.timeout(15000), headers: {
      "Content-Type": "application/json; charset=utf-8",
      Authorization: authorization(body, timestamp, required("TENCENT_SES_SECRET_ID"), required("TENCENT_SES_SECRET_KEY")),
      "X-TC-Action": action, "X-TC-Version": "2020-10-02",
      "X-TC-Region": required("TENCENT_SES_REGION"), "X-TC-Timestamp": String(timestamp),
    },
  });
  const data = (await response.json()).Response;
  if (!data) throw new Error(`Invalid Tencent API response ${response.status}`);
  if (data.Error) throw Object.assign(new Error(data.Error.Message), {
    code: data.Error.Code, requestId: data.RequestId, rejected: true,
  });
  return data;
}

export function sendFailureStatus(error) {
  return error.rejected ? "failed" : "unknown";
}
