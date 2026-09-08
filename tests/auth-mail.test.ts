import { afterEach, expect, it, vi } from "vitest";

const sdk = vi.hoisted(() => ({ send: vi.fn(), options: vi.fn() }));
vi.mock("tencentcloud-sdk-nodejs-ses", () => ({
  ses: { v20201002: { Client: class {
    constructor(options: unknown) { sdk.options(options); }
    SendEmail = sdk.send;
  } } },
}));

import { sendLoginCode } from "@/lib/auth-mail";
import { EMAIL_OTP_EXPIRES_IN_SECONDS } from "@/lib/auth-config";

afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });

it("sends both approved template variables in Guangzhou with the actual OTP lifetime", async () => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("AUTH_DEV_OTP", "123456");
  vi.stubEnv("TENCENT_SES_SECRET_ID", "test-secret-id");
  vi.stubEnv("TENCENT_SES_SECRET_KEY", "test-secret-key");
  vi.stubEnv("TENCENT_SES_REGION", "ap-guangzhou");
  vi.stubEnv("TENCENT_SES_FROM", "sender@example.com");
  vi.stubEnv("TENCENT_SES_TEMPLATE_ID", "59084");
  vi.stubEnv("TENCENT_SES_CODE_VARIABLE", "code");
  sdk.send.mockResolvedValue({});

  await sendLoginCode("recipient@example.com", "123456");

  expect(sdk.options).toHaveBeenCalledWith(expect.objectContaining({ region: "ap-guangzhou" }));
  expect(sdk.send).toHaveBeenCalledWith(expect.objectContaining({
    FromEmailAddress: "sender@example.com",
    Destination: ["recipient@example.com"],
    Template: {
      TemplateID: 59084,
      TemplateData: JSON.stringify({ code: "123456", minutes: String(EMAIL_OTP_EXPIRES_IN_SECONDS / 60) }),
    },
  }));
});

it("skips email only for the configured development OTP", async () => {
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("AUTH_DEV_OTP", "246810");

  await sendLoginCode("demo@example.com", "246810");

  expect(sdk.options).not.toHaveBeenCalled();
  expect(sdk.send).not.toHaveBeenCalled();
});
