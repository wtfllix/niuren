import { createHash, createHmac } from "node:crypto";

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
