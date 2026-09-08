"use client";

import Link from "next/link";
import { createPortal } from "react-dom";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, BadgeCheck, ChevronLeft, Cloud, KeyRound, LogIn, LogOut, Mail, MessageSquareText, ShieldCheck, Trash2, UserRound, X } from "lucide-react";

type PendingImport = { id: string; createdAt: string; counts: Record<string, number> };
type AccountState = { enabled: boolean; user: { id: string; email: string; publicNumber: number } | null; revealNumber?: boolean; pending?: PendingImport[] };
const sections = { notes: "便利贴", personComments: "人物留言", eventComments: "事件留言", personRatings: "人物评分", eventRatings: "事件评分", noteLikes: "便利贴点赞", danmuLikes: "弹幕点赞", danmuFavorites: "弹幕收藏" };
type Section = keyof typeof sections;

async function requestJson(path: string, body?: object) {
  const response = await fetch(path, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" });
  const data = await response.json();
  if (!response.ok) {
    const error = new Error(data.error?.message || data.error || data.message || "操作失败，请稍后重试。");
    Object.assign(error, { retryAfter: Number(response.headers.get("retry-after") || 0) });
    throw error;
  }
  return data;
}

function errorMessage(error: unknown) { return error instanceof Error ? error.message : "操作失败，请稍后重试。"; }

function AccountDialog({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { dialog?.close(); document.body.style.overflow = previousOverflow; };
  }, []);
  return createPortal(
    <dialog ref={ref} className="account-dialog" aria-labelledby="account-dialog-title" onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <header><h2 id="account-dialog-title">{title}</h2><button type="button" className="account-icon" aria-label="关闭" title="关闭" onClick={onClose}><X size={20} /></button></header>
      {children}
    </dialog>, document.body,
  );
}

function useCodeSender() {
  const [remaining, setRemaining] = useState(0);
  const [sending, setSending] = useState(false);
  useEffect(() => {
    const timer = window.setInterval(() => setRemaining((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearInterval(timer);
  }, []);
  async function send(email: string) {
    setSending(true);
    try {
      await requestJson("/api/auth/email-otp/send-verification-otp", { email, type: "sign-in" });
      setRemaining(60);
    } catch (error) {
      const retry = (error as { retryAfter?: number }).retryAfter;
      if (retry) setRemaining(retry);
      throw error;
    } finally { setSending(false); }
  }
  return { remaining, sending, send };
}

function ImportChoices({ pending, onChange }: { pending: PendingImport[]; onChange: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function merge(id: string) {
    setBusy(true); setError("");
    try { await requestJson("/api/account", { action: "merge", source: id }); await onChange(); }
    catch (error) { setError(errorMessage(error)); }
    finally { setBusy(false); }
  }
  return <div className="account-imports">
    {pending.map((entry, index) => <section key={entry.id}>
      <header><strong>游客记录 {index + 1}</strong><small>{new Date(entry.createdAt).toLocaleDateString("zh-CN")}</small></header>
      <dl>{Object.entries(entry.counts).filter(([, count]) => count > 0).map(([key, count]) => <div key={key}><dt>{sections[key as Section]}</dt><dd>{count} 条</dd></div>)}</dl>
      <button type="button" disabled={busy} onClick={() => void merge(entry.id)}><Cloud size={17} />{busy ? "正在保存…" : "保存到账号"}</button>
    </section>)}
    {error && <p role="alert" className="account-error">{error}</p>}
  </div>;
}

function NumberRevealDialog({ publicNumber, onDone }: { publicNumber: number; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function acknowledge() {
    if (busy) return;
    setBusy(true); setError("");
    try { await requestJson("/api/account", { action: "acknowledge-number" }); onDone(); }
    catch (error) { setError(errorMessage(error)); setBusy(false); }
  }
  return <AccountDialog title="欢迎加入牛棚" onClose={() => void acknowledge()}>
    <div className="account-number-reveal">
      <span className="account-passport-mark"><BadgeCheck size={18} />牛棚通行证</span>
      <output className="account-public-number" aria-label={`NIU ID ${publicNumber}`}>
        <span>NIU ID</span>
        <strong>{publicNumber}</strong>
      </output>
      <button type="button" disabled={busy} onClick={() => void acknowledge()}><BadgeCheck size={18} />{busy ? "正在确认…" : "收下通行证"}</button>
      {error && <p role="alert" className="account-error">{error}</p>}
    </div>
  </AccountDialog>;
}

export function AccountLoginDialog({ onClose, returnTo = "/account" }: { onClose: () => void; returnTo?: string }) {
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [account, setAccount] = useState<AccountState | null>(null);
  const [publicNumber, setPublicNumber] = useState<number | null>(null);
  const code = useCodeSender();
  // A full navigation discards all anonymous interaction state after login.
  const enterAccount = () => { window.location.assign(returnTo.startsWith("/") && !returnTo.startsWith("//") ? returnTo : "/account"); };
  function finishLogin(data: AccountState) {
    if (data.revealNumber && data.user?.publicNumber) {
      setAccount(null);
      setPublicNumber(data.user.publicNumber);
    } else enterAccount();
  }
  async function refresh() {
    const data: AccountState = await requestJson("/api/account");
    if (!data.user) throw new Error("登录未完成，请重试。");
    if (data.pending?.length) setAccount(data);
    else finishLogin(data);
  }
  async function send() {
    setError("");
    try { await code.send(email); setSent(true); }
    catch (error) { setError(errorMessage(error)); }
  }
  async function login() {
    setBusy(true); setError("");
    try { await requestJson("/api/auth/sign-in/email-otp", { email, otp }); await refresh(); }
    catch (error) { setError(errorMessage(error)); }
    finally { setBusy(false); }
  }
  if (publicNumber !== null) return <NumberRevealDialog publicNumber={publicNumber} onDone={enterAccount} />;
  return <AccountDialog title={account ? "保存游客记录" : sent ? "输入验证码" : "邮箱登录"} onClose={account ? () => finishLogin(account) : onClose}>
    {account ? <div className="account-import-flow">
      <p className="account-email">{account.user?.email}</p>
      <strong>发现一些游客互动</strong>
      <ImportChoices pending={account.pending || []} onChange={refresh} />
      <button className="account-secondary" disabled={busy} onClick={() => finishLogin(account)}>稍后处理</button>
      <small>可在“我的账号”继续保存</small>
    </div> : <div className="account-login-flow">
      {!sent && <p className="account-login-welcome">欢迎来到三千牛棚</p>}
      {!sent ? <form onSubmit={(event) => { event.preventDefault(); void send(); }}>
        <label>邮箱<input type="email" autoComplete="email" autoFocus required maxLength={254} value={email} disabled={code.sending} onChange={(event) => setEmail(event.target.value)} /></label>
        <button type="submit" disabled={code.sending || code.remaining > 0}><Mail size={17} />{code.remaining ? `${code.remaining} 秒后重试` : code.sending ? "正在发送…" : "发送验证码"}</button>
      </form> : <>
        <button className="account-email-choice" type="button" onClick={() => { setSent(false); setOtp(""); setError(""); }}><ChevronLeft size={16} /><span>{email}</span></button>
        <form onSubmit={(event) => { event.preventDefault(); void login(); }}>
          <label>六位验证码<input autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" autoFocus required maxLength={6} value={otp} onChange={(event) => setOtp(event.target.value.replace(/\D/g, ""))} /></label>
          <button disabled={busy} type="submit"><KeyRound size={17} />{busy ? "正在登录…" : "验证并登录"}</button>
        </form>
        <button className="account-secondary" type="button" disabled={code.sending || code.remaining > 0 || busy} onClick={() => void send()}>{code.remaining ? `${code.remaining} 秒后重新发送` : "重新发送验证码"}</button>
      </>}
      <p className="account-fine">未注册邮箱将自动创建账号 · <Link href="/privacy">隐私说明</Link></p>
      <button className="account-guest" onClick={onClose}>继续游客浏览</button>
    </div>}
    {error && <p role="alert" className="account-error">{error}</p>}
  </AccountDialog>;
}

const HOME_LOGIN_PROMPT_DISMISSED = "niuren-home-login-prompt-dismissed";

export function HomeLoginPrompt() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    try {
      if (window.sessionStorage.getItem(HOME_LOGIN_PROMPT_DISMISSED)) return;
    } catch {
      // The prompt still works when browser storage is unavailable.
    }
    let active = true;
    void requestJson("/api/account")
      .then((state: AccountState) => { if (active && state.enabled && !state.user) setOpen(true); })
      .catch(() => {});
    return () => { active = false; };
  }, []);
  function close() {
    try { window.sessionStorage.setItem(HOME_LOGIN_PROMPT_DISMISSED, "1"); } catch {}
    setOpen(false);
  }
  return open ? <AccountLoginDialog onClose={close} /> : null;
}

export function AccountEntry({ variant = "menu" }: { variant?: "menu" | "avatar" }) {
  const [state, setState] = useState<AccountState | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => { let active = true; void requestJson("/api/account").then((data) => { if (active) setState(data); }).catch(() => {}); return () => { active = false; }; }, []);
  if (variant === "avatar") {
    if (!state) return <span className="nav-account-placeholder" aria-hidden="true" />;
    if (!state.enabled) return <Link href="/account" className="nav-account-entry" aria-label="用户入口" title="用户入口"><UserRound size={21} /></Link>;
    return <>{state.user
      ? <Link href="/account" className="nav-account-entry" aria-label="我的账号" title="我的账号"><UserRound size={21} /></Link>
      : <button type="button" className="nav-account-entry" aria-label="邮箱登录" title="邮箱登录" onClick={() => setOpen(true)}><UserRound size={21} /></button>}
      {open && <AccountLoginDialog onClose={() => setOpen(false)} />}
    </>;
  }
  if (!state?.enabled) return null;
  return <>{state.user ? <Link href="/account" className="nav-bubble"><UserRound size={16} />我的账号</Link> : <button type="button" className="nav-bubble" onClick={() => setOpen(true)}><LogIn size={16} />邮箱登录</button>}{open && <AccountLoginDialog onClose={() => setOpen(false)} />}</>;
}

type AccountItem = { id: string; title?: string; content?: string; nickname?: string; status?: string; score?: number; createdAt: string };
type AccountView = "activity" | "security";

const accountViews = [
  { id: "activity", label: "我的互动", description: "查看和管理站内记录", icon: MessageSquareText },
  { id: "security", label: "账号与安全", description: "登录设备与账号注销", icon: ShieldCheck },
] satisfies { id: AccountView; label: string; description: string; icon: typeof MessageSquareText }[];

export function AccountPanel() {
  const [state, setState] = useState<AccountState | null>(null);
  const [view, setView] = useState<AccountView>("activity");
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const [section, setSection] = useState<Section>("notes");
  const [page, setPage] = useState(0);
  const [items, setItems] = useState<AccountItem[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [otp, setOtp] = useState("");
  const [revision, setRevision] = useState(0);
  const code = useCodeSender();
  const userId = state?.user?.id;
  async function refresh() { setState(await requestJson("/api/account")); setRevision((value) => value + 1); }
  useEffect(() => { let active = true; void requestJson("/api/account").then((data) => { if (active) { setState(data); setLoading(false); } }).catch((error) => { if (active) { setError(errorMessage(error)); setLoading(false); } }); return () => { active = false; }; }, []);
  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    void fetch(`/api/account?section=${section}&page=${page}`, { signal: controller.signal, cache: "no-store" }).then(async (response) => {
      const data = await response.json();
      if (!response.ok || !data.items) throw new Error(data.error || "登录已失效，请刷新页面。");
      setItems(data.items); setHasMore(data.hasMore); setLoading(false);
    }).catch((error) => { if (!controller.signal.aborted) { setError(errorMessage(error)); setLoading(false); } });
    return () => controller.abort();
  }, [userId, section, page, revision]);
  async function run(action: object, leave = false) {
    setBusy(true); setError("");
    try {
      await requestJson("/api/account", action);
      // A full navigation clears the previous account's component state.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      if (leave) window.location.assign("/");
      else { setLoading(true); await refresh(); }
    }
    catch (error) { setError(errorMessage(error)); }
    finally { setBusy(false); }
  }
  if (!state?.user) return <div className="account-panel"><h1>我的账号</h1>{loading ? <p role="status">正在读取…</p> : <><p>{state?.enabled ? "尚未登录" : "邮箱登录尚未开放"}</p>{state?.enabled && <button onClick={() => setOpen(true)}><LogIn size={17} />邮箱登录</button>}<Link href="/">继续游客浏览</Link></>}{error && <p role="alert">{error}</p>}{open && <AccountLoginDialog onClose={() => setOpen(false)} />}</div>;
  const currentView = accountViews.find((item) => item.id === view)!;

  return <div className="account-panel account-workspace">
    <aside className="account-sidebar" aria-label="账号功能">
      <header className="account-identity">
        <span className="account-avatar" aria-hidden="true"><UserRound size={24} /></span>
        <div><h1>我的账号</h1><p className="account-email">{state.user.email}</p><p className="account-number-inline">NIU ID <strong>{state.user.publicNumber}</strong></p></div>
      </header>
      <nav className="account-nav" aria-label="账号页面">
        {accountViews.map((item) => {
          const Icon = item.icon;
          return <button
            key={item.id}
            type="button"
            className={view === item.id ? "account-nav-item is-active" : "account-nav-item"}
            aria-current={view === item.id ? "page" : undefined}
            onClick={() => { setView(item.id); setError(""); }}
          >
            <Icon size={19} />
            <span><strong>{item.label}</strong><small>{item.description}</small></span>
          </button>;
        })}
      </nav>
    </aside>

    <main className="account-content">
      <header className="account-view-header">
        <div>
          <p>账号中心</p>
          <h2>{currentView.label}</h2>
          <span>{currentView.description}</span>
        </div>
        {view === "activity" && <label className="account-view-filter">内容类型<select value={section} onChange={(event) => { setSection(event.target.value as Section); setPage(0); setItems([]); setLoading(true); setError(""); }}>{Object.entries(sections).map(([key, title]) => <option key={key} value={key}>{title}</option>)}</select></label>}
      </header>

      {view === "activity" && <section className="account-band">
        {state.pending?.length ? <aside className="account-pending-imports">
          <header><div><strong>待保存的游客记录</strong><span>可稍后处理</span></div><Cloud size={20} /></header>
          <ImportChoices pending={state.pending} onChange={refresh} />
        </aside> : null}
        {loading ? <p role="status">正在读取…</p> : items.length ? <ul className="account-items">{items.map((item) => <li key={item.id}>
          <div>
            {item.nickname && <strong>{item.nickname}</strong>}
            <p>{item.score ? `${item.title} · ${item.score} 星` : item.content || "内容已不再公开"}</p>
          <small>{new Date(item.createdAt).toLocaleString("zh-CN")}</small>
          </div>
          {["notes", "personComments", "eventComments"].includes(section) && <button
            className="account-icon" disabled={busy} aria-label="删除这条内容" title="删除这条内容"
            onClick={() => {
              if (window.confirm("永久删除这条内容？删除后无法恢复。")) void run({ action: "delete-content", section, id: item.id });
            }}
          ><Trash2 size={18} /></button>}
        </li>)}</ul> : <p className="account-empty">暂无记录</p>}
        <div className="account-pagination"><button className="account-icon" title="上一页" aria-label="上一页" disabled={!page || loading} onClick={() => { setPage(page - 1); setLoading(true); }}><ArrowLeft size={18} /></button><span>第 {page + 1} 页</span><button className="account-icon" title="下一页" aria-label="下一页" disabled={!hasMore || loading} onClick={() => { setPage(page + 1); setLoading(true); }}><ArrowRight size={18} /></button></div>
      </section>}

      {view === "security" && <section className="account-band">
        <h3>登录设备</h3>
        <p>退出当前浏览器，或撤销此账号在所有设备上的登录状态。</p>
        <div className="account-actions"><button disabled={busy} onClick={() => void run({ action: "sign-out", all: false }, true)}><LogOut size={17} />退出当前设备</button><button disabled={busy} className="account-secondary" onClick={() => { if (window.confirm("退出所有设备，包括当前设备？")) void run({ action: "sign-out", all: true }, true); }}>退出全部设备</button></div>
        <div className="account-danger-zone"><h3>注销账号</h3><p>永久删除账号及其全部站内内容，此操作无法恢复。</p><button className="account-danger" disabled={busy} onClick={() => { setError(""); setDeleting(true); }}>注销账号</button></div>
      </section>}

      {error && !deleting && <p role="alert" className="account-error">{error}</p>}
    </main>
    {deleting && <AccountDialog title="永久注销账号" onClose={() => { if (!busy) setDeleting(false); }}><p>账号及其全部留言、便利贴、评分、点赞、收藏和赛事预测将永久删除。所有设备会退出登录，删除后无法恢复。</p><p>未合并的匿名记录不在删除范围内。</p><p className="account-email">{state.user.email}</p><button disabled={code.sending || code.remaining > 0 || busy} onClick={() => { setError(""); void code.send(state.user!.email).catch((error) => setError(errorMessage(error))); }}><Mail size={17} />{code.remaining ? `${code.remaining} 秒后重新发送` : "发送邮箱验证码"}</button><form onSubmit={(event) => { event.preventDefault(); void run({ action: "delete-account", otp }, true); }}><label>验证码<input inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" required maxLength={6} value={otp} onChange={(event) => setOtp(event.target.value.replace(/\D/g, ""))} /></label><button className="account-danger" disabled={busy} type="submit"><Trash2 size={17} />{busy ? "正在删除…" : "验证并永久注销"}</button></form>{error && <p role="alert" className="account-error">{error}</p>}</AccountDialog>}
    {state.revealNumber && <NumberRevealDialog publicNumber={state.user.publicNumber} onDone={() => setState((current) => current ? { ...current, revealNumber: false } : current)} />}
  </div>;
}
