import "server-only";
import { randomBytes, createHash, createHmac } from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { emailOTP } from "better-auth/plugins";
import { getDatabasePool } from "@/lib/database";
import { EMAIL_OTP_EXPIRES_IN_SECONDS, requiredAuthSetting } from "@/lib/auth-config";
import { sendLoginCode } from "@/lib/auth-mail";

export const authRequestIdentity = new AsyncLocalStorage<{ anonymousHash: string }>();

export function accountInteractionHash(id: string) {
  return createHash("sha256").update(`account:${id}`).digest("hex");
}

function createAuth() {
  const pool = getDatabasePool();
  if (!pool) throw new Error("Authentication database unavailable");
  const secret = requiredAuthSetting("BETTER_AUTH_SECRET");
  if (secret.length < 32) throw new Error("Authentication secret too short");
  const developmentOTP = process.env.NODE_ENV === "development" ? process.env.AUTH_DEV_OTP?.trim() : undefined;
  if (developmentOTP && !/^\d{6}$/.test(developmentOTP)) throw new Error("AUTH_DEV_OTP must be six digits");
  return betterAuth({
    appName: "Niuren",
    baseURL: requiredAuthSetting("BETTER_AUTH_URL"),
    secret,
    database: pool,
    telemetry: { enabled: false },
    emailAndPassword: { enabled: false },
    user: {
      modelName: "auth_users",
      additionalFields: {
        interactionHash: { type: "string", required: false, input: false, returned: false },
        role: { type: "string", defaultValue: "user", input: false },
        banned: { type: "boolean", defaultValue: false, input: false },
        publicNumber: { type: "number", required: false, input: false, fieldName: "public_number" },
      },
      changeEmail: { enabled: false },
      deleteUser: { enabled: false },
    },
    session: {
      modelName: "auth_sessions",
      expiresIn: 60 * 60 * 24 * 30,
      disableSessionRefresh: true,
      cookieCache: { enabled: false },
    },
    account: { modelName: "auth_accounts" },
    verification: { modelName: "auth_verifications" },
    rateLimit: { enabled: true, storage: "database", modelName: "auth_rate_limits", window: 60, max: 60 },
    advanced: {
      cookiePrefix: "niuren_auth",
      ipAddress: { ipAddressHeaders: ["x-real-ip"] },
      database: { generateId: () => randomBytes(32).toString("hex") },
    },
    databaseHooks: {
      user: { create: { before: async (user) => {
        let id = authRequestIdentity.getStore()?.anonymousHash || randomBytes(32).toString("hex");
        // Reservations survive deletion so an old browser can never recreate a deleted identity.
        const reserved = await pool.query("INSERT INTO auth_identity_ids (id) VALUES ($1) ON CONFLICT DO NOTHING RETURNING id", [id]);
        if (!reserved.rowCount) {
          id = randomBytes(32).toString("hex");
          await pool.query("INSERT INTO auth_identity_ids (id) VALUES ($1)", [id]);
        }
        return { data: { ...user, id, interactionHash: accountInteractionHash(id) } };
      } } },
      session: { create: { before: async (session) => {
        const result = await pool.query("SELECT id FROM auth_users WHERE id = $1 AND NOT banned", [session.userId]);
        if (!result.rowCount) throw new APIError("FORBIDDEN", { message: "账号不可用。" });
      } } },
    },
    plugins: [emailOTP({
      otpLength: 6,
      ...(developmentOTP ? { generateOTP: () => developmentOTP } : {}),
      expiresIn: EMAIL_OTP_EXPIRES_IN_SECONDS,
      allowedAttempts: 5,
      rateLimit: { window: 60, max: 10 },
      storeOTP: { hash: async (otp) => createHmac("sha256", secret).update(`otp:${otp}`).digest("hex") },
      changeEmail: { enabled: false },
      sendVerificationOTP: async ({ email, otp, type }) => {
        if (type !== "sign-in") throw new APIError("BAD_REQUEST");
        try { await sendLoginCode(email, otp); }
        catch { throw new APIError("SERVICE_UNAVAILABLE", { message: "验证码邮件发送失败，请稍后重试。" }); }
      },
    })],
  });
}

let instance: ReturnType<typeof createAuth> | undefined;
export function getAuth() { return instance ??= createAuth(); }
