"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";

type StudioLoginFormProps = {
  configured: boolean;
  initialMessage?: string;
};

const redirectMessages: Record<string, string> = {
  invalid: "密码不正确，请重新输入。",
  rate: "尝试次数过多，请 15 分钟后再试。",
  unavailable: "工作台登录暂时不可用，请联系管理员。",
};

export function StudioLoginForm({ configured, initialMessage }: StudioLoginFormProps) {
  const router = useRouter();
  const [message, setMessage] = useState(initialMessage);
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(undefined);
    setSubmitting(true);

    try {
      const response = await fetch(event.currentTarget.action, {
        method: "POST",
        body: new FormData(event.currentTarget),
        credentials: "same-origin",
        redirect: "manual",
      });
      const location = response.headers.get("location");
      if (!location) throw new Error("登录响应缺少跳转地址。");
      const destination = new URL(location, window.location.href);
      if (destination.origin !== window.location.origin) throw new Error("登录跳转地址无效。");

      const error = destination.searchParams.get("error");
      if (error) {
        setMessage(redirectMessages[error] ?? "登录失败，请重试。");
        setSubmitting(false);
        return;
      }

      router.replace(`${destination.pathname}${destination.search}${destination.hash}`);
    } catch {
      setMessage("登录请求失败，请检查网络后重试。");
      setSubmitting(false);
    }
  }

  return <form action="/api/v1/danmu/studio/login" method="post" onSubmit={submit}>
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
      disabled={!configured || submitting}
    />
    {message ? <strong role="alert">{message}</strong> : null}
    <button type="submit" disabled={!configured || submitting}>
      {submitting ? "验证中..." : "进入工作台"}
    </button>
  </form>;
}
