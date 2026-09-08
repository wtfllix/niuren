import "server-only";

export const EMAIL_OTP_EXPIRES_IN_SECONDS = 300;

export function authEnabled() {
  return process.env.AUTH_ENABLED === "true";
}

export function requiredAuthSetting(name: string) {
  const value = process.env[name]?.trim();
  if (!value || value.includes("replace-with")) throw new Error(`Missing ${name}`);
  return value;
}
