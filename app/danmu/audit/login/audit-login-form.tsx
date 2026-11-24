"use client";

import { type FormEvent, useState } from "react";
import { AUDIT_API } from "@/lib/danmu/audit-types";
import { AuditRequestError, auditRequest, useAuditHydrated } from "@/components/danmu-audit/audit-browser";

export function AuditLoginForm({ configured }: { configured: boolean }) {
  const [message, setMessage] = useState(configured ? "" : "审计登录暂不可用，请联系管理员。");
  const [loading, setLoading] = useState(false);
  const hydrated = useAuditHydrated();
  const disabled = !configured || loading || !hydrated;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    setLoading(true);
    const password = new FormData(event.currentTarget).get("password");
    try {
      await auditRequest(`${AUDIT_API}/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      window.location.replace("/danmu/audit");
    } catch (error) {
      setMessage(error instanceof AuditRequestError ? error.message : "登录请求失败，请检查网络后重试。");
      setLoading(false);
    }
  }

  return <form onSubmit={submit} method="post" action={`${AUDIT_API}/login`}>
    <label htmlFor="audit-password">访问密码</label>
    <input id="audit-password" name="password" type="password" autoComplete="current-password"
      maxLength={128} required disabled={disabled} />
    {message && <p className="audit-error" role="alert">{message}</p>}
    <button type="submit" className="audit-primary" disabled={disabled}>
      {loading ? "验证中…" : "进入审计工作台"}
    </button>
  </form>;
}
