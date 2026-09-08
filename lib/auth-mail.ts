import "server-only";
import { ses } from "tencentcloud-sdk-nodejs-ses";
import { EMAIL_OTP_EXPIRES_IN_SECONDS, requiredAuthSetting } from "@/lib/auth-config";

export async function sendLoginCode(email: string, otp: string) {
  if (process.env.NODE_ENV === "development" && process.env.AUTH_DEV_OTP === otp) return;
  const client = new ses.v20201002.Client({
    credential: {
      secretId: requiredAuthSetting("TENCENT_SES_SECRET_ID"),
      secretKey: requiredAuthSetting("TENCENT_SES_SECRET_KEY"),
    },
    region: requiredAuthSetting("TENCENT_SES_REGION"),
    profile: { httpProfile: { reqTimeout: 15 } },
  });
  const templateId = Number(requiredAuthSetting("TENCENT_SES_TEMPLATE_ID"));
  if (!Number.isSafeInteger(templateId) || templateId <= 0) throw new Error("Invalid mail template");
  await client.SendEmail({
    FromEmailAddress: requiredAuthSetting("TENCENT_SES_FROM"),
    Destination: [email],
    Subject: process.env.TENCENT_SES_SUBJECT?.trim() || "登录验证码",
    Template: {
      TemplateID: templateId,
      TemplateData: JSON.stringify({
        [process.env.TENCENT_SES_CODE_VARIABLE || "code"]: otp,
        minutes: String(EMAIL_OTP_EXPIRES_IN_SECONDS / 60),
      }),
    },
  });
}
