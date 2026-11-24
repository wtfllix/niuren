"use client";

import { useCallback, useState } from "react";
import { AUDIT_API, AUDIT_LOGIN, type AuditFilters } from "@/lib/danmu/audit-types";
import { auditRequest, useAuditHydrated } from "./audit-browser";
import { AuditHistoryPanel } from "./audit-history-panel";
import { AuditHotPanel, type AuditHotStatus } from "./audit-hot-panel";

const connectionText: Record<AuditHotStatus, string> = {
  connecting: "正在连接",
  connected: "数据已连接",
  paused: "监控已暂停",
  limited: "数据源限流",
  unavailable: "数据暂不可用",
};

export function DanmuAuditDashboard() {
  const hydrated = useAuditHydrated();
  const [connection, setConnection] = useState<AuditHotStatus>("connecting");
  const [expired, setExpired] = useState(false);
  const [logoutPending, setLogoutPending] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const [related, setRelated] = useState<{ id: number; filters: AuditFilters } | null>(null);

  const endSession = useCallback(() => {
    setExpired(true);
    window.location.replace(AUDIT_LOGIN);
  }, []);

  async function logout() {
    setLogoutPending(true);
    setLogoutError("");
    try {
      await auditRequest(`${AUDIT_API}/logout`, { method: "POST" });
      endSession();
    } catch {
      setLogoutError("退出请求失败，请重试。");
      setLogoutPending(false);
    }
  }

  if (expired) return <div className="audit-login" role="status">正在返回登录页…</div>;

  return <div className="audit-workspace" inert={!hydrated}>
    <header className="audit-top">
      <h1>三千牛棚 · 弹幕审计</h1>
      <div className="audit-top-actions">
        <span className="audit-connection" data-state={connection} role="status">{connectionText[connection]}</span>
        <button type="button" onClick={logout} disabled={logoutPending}>退出登录</button>
      </div>
      {logoutError && <p className="audit-error" role="alert">{logoutError}</p>}
    </header>
    <div className="audit-grid">
      <AuditHistoryPanel key={related?.id ?? 0} onUnauthorized={endSession} related={related?.filters} />
      <AuditHotPanel onUnauthorized={endSession} onStatus={setConnection}
        onRelated={(filters) => setRelated((previous) => ({ id: (previous?.id ?? 0) + 1, filters }))} />
    </div>
  </div>;
}
