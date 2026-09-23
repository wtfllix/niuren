"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";

type StudioLoginFormProps = {
  configured: boolean;
  initialMessage?: string;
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
        redirect: "follow",
      });
      const destination = new URL(response.url, window.location.href);
      if (destination.origin !== window.location.origin) throw new Error("登录跳转地址无效。");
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
