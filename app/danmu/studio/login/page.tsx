import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { KeyRound } from "lucide-react";
import { hasStudioSession, studioAuthConfigured } from "@/lib/danmu/studio-auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "主播工作台登录",
  robots: { index: false, follow: false },
};

const messages: Record<string, string> = {
  invalid: "密码不正确，请重新输入。",
  rate: "尝试次数过多，请 15 分钟后再试。",
  unavailable: "工作台登录暂时不可用，请联系管理员。",
};

export default async function StudioLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  if (hasStudioSession(await headers())) redirect("/danmu/studio");
  const { error } = await searchParams;
  const message = error ? messages[error] : undefined;
  const configured = studioAuthConfigured();

  return <div className="studio-login-page">
    <section className="studio-login-panel" aria-labelledby="studio-login-title">
      <div className="studio-login-mark"><KeyRound size={24} aria-hidden="true" /></div>
      <p>NIU123 LIVE</p>
      <h1 id="studio-login-title">主播工作台</h1>
      <span>请输入工作台密码继续</span>
      <form action="/api/v1/danmu/studio/login" method="post">
        <label htmlFor="studio-password">工作台密码</label>
        <input
          id="studio-password"
          name="password"
          type="password"
          inputMode="numeric"
          autoComplete="current-password"
          maxLength={128}
          required
          autoFocus
          disabled={!configured}
        />
        {message ? <strong role="alert">{message}</strong> : null}
        <button type="submit" disabled={!configured}>进入工作台</button>
      </form>
    </section>
  </div>;
}
