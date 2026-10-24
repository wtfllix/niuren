"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Search } from "lucide-react";

type User = { id: string; email: string; role: "user" | "admin"; publicNumber: number; banned: boolean; createdAt: string };

export function UserManager() {
  const [users, setUsers] = useState<User[]>([]);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void fetch(`/api/manage/users?q=${encodeURIComponent(search)}&page=${page}`, { signal: controller.signal }).then(async (response) => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setUsers(data.users); setHasMore(data.hasMore);
    }).catch((error) => { if (!controller.signal.aborted) setError(error.message); });
    return () => controller.abort();
  }, [search, page, revision]);
  async function toggle(user: User) {
    if (!window.confirm(user.banned ? "解除该账号的封禁？" : "封禁该账号并退出其所有设备？")) return;
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/manage/users", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: user.id, banned: !user.banned }) });
      if (!response.ok) throw new Error((await response.json()).error);
      setRevision((value) => value + 1);
    } catch (error) { setError(error instanceof Error ? error.message : "操作失败。"); }
    finally { setBusy(false); }
  }
  return <div className="account-panel"><form className="account-toolbar" onSubmit={(event) => { event.preventDefault(); setPage(0); setSearch(query); setError(""); }}><label>邮箱、NIU ID 或用户 ID<input value={query} onChange={(event) => setQuery(event.target.value)} maxLength={254} /></label><button title="搜索用户" aria-label="搜索用户" className="account-icon"><Search size={18} /></button></form>{error && <p role="alert" className="account-error">{error}</p>}<ul className="account-items">{users.map((user) => <li key={user.id}><div><strong className="account-email">{user.email}</strong><p>NIU ID {user.publicNumber} · {user.role === "admin" ? "管理员" : "普通用户"} · {user.banned ? "已封禁" : "正常"}</p><small>{new Date(user.createdAt).toLocaleString("zh-CN")}</small></div><button disabled={busy} className={user.banned ? "account-secondary" : "account-danger"} onClick={() => void toggle(user)}>{user.banned ? "解除封禁" : "封禁"}</button></li>)}</ul>{!users.length && <p>暂无账号</p>}<div className="account-pagination"><button className="account-icon" disabled={!page} title="上一页" aria-label="上一页" onClick={() => setPage(page - 1)}><ArrowLeft size={18} /></button><span>第 {page + 1} 页</span><button className="account-icon" disabled={!hasMore} title="下一页" aria-label="下一页" onClick={() => setPage(page + 1)}><ArrowRight size={18} /></button></div></div>;
}
