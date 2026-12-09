"use client";

import Link from "next/link";
import Image from "next/image";
import { createPortal } from "react-dom";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { MODAL_PRIORITY, useModalPriority } from "@/lib/modal-priority";
import { ArrowLeft, ArrowRight, BadgeCheck, ChevronDown, ChevronLeft, Cloud, Coins, KeyRound, Library, LockKeyhole, LogIn, LogOut, Mail, MessageSquareText, Share2, ShieldCheck, Shuffle, Trash2, UserRound, X } from "lucide-react";
import { AccountAvatarEditor } from "@/components/account-avatar-editor";
import { AccountHonorLibraryDialog } from "@/components/account-honor-library-dialog";
import {
  ACCOUNT_STATE_CHANGED_EVENT,
  fetchAccountState,
  invalidateAccountCache,
  notifyAccountStateChanged,
} from "@/lib/account-client";
import { AccountLiveCheckin } from "@/components/account-live-checkin";
import { AccountPassport } from "@/components/account-passport";
import { AccountPointsGuide } from "@/components/account-points-guide";
import { AccountShareDialog } from "@/components/account-share-dialog";
import type { AccountHonorCollectionItem, Honor } from "@/lib/account-honors";
import { accountDisplayName } from "@/lib/account-profile-validation";
import type { ResidentStatusState } from "@/lib/account-resident-status";
import { NIU_RESIDENCES, mapResidenceAddress, randomNiuResidence } from "@/lib/account-residences";
import { getHighestUnlockedResidentStatus, getNextResidentStatus, RESIDENT_STATUSES, type ResidentStatusId } from "@/lib/account-resident-status";

type PendingImport = { id: string; createdAt: string; counts: Record<string, number> };
type AccountState = { enabled: boolean; user: { id: string; role?: "user" | "admin"; name: string; email: string; publicNumber: number; joinedAt?: string; avatarUrl?: string | null; niuAddress?: string | null; locationProvince?: string | null; locationCity?: string | null } | null; revealNumber?: boolean; pending?: PendingImport[]; honors?: { owned: { id: string; unlockedAt: string; source: string }[]; display: string[]; collection: AccountHonorCollectionItem[] }; residentStatus?: ResidentStatusState };
type PermitState = { userId: string; savedName: string; draftName: string; savedHonors: Honor[]; draftHonors: Honor[]; savedNiuAddress: string; draftNiuAddress: string; savedResidentStatusId: ResidentStatusId | null; draftResidentStatusId: ResidentStatusId | null };
const ACCOUNT_AVATAR_EVENT = "niuren:account-avatar-changed";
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

function AccountAvatarContent({ avatarUrl, sizes, placeholderSize }: { avatarUrl?: string | null; sizes: string; placeholderSize: number }) {
  return avatarUrl
    ? <Image src={avatarUrl} alt="用户头像" fill sizes={sizes} unoptimized />
    : <UserRound size={placeholderSize} aria-hidden="true" />;
}

function updateAvatar(state: AccountState | null, avatarUrl: string) {
  return state?.user ? { ...state, user: { ...state.user, avatarUrl } } : state;
}

function initialPermitState(user: NonNullable<AccountState["user"]>, honors: AccountState["honors"], residentStatus?: ResidentStatusState): PermitState {
  const displayName = accountDisplayName(user.name, user.publicNumber);
  const niuAddress = user.niuAddress ?? randomNiuResidence();
  const displayedHonors = (honors?.display ?? [])
    .map((id) => honors?.collection?.find((honor) => honor.id === id && honor.owned))
    .filter((honor): honor is AccountHonorCollectionItem => Boolean(honor));
  return { userId: user.id, savedName: displayName, draftName: displayName, savedHonors: displayedHonors, draftHonors: [...displayedHonors], savedNiuAddress: niuAddress, draftNiuAddress: niuAddress, savedResidentStatusId: residentStatus?.selectedId ?? null, draftResidentStatusId: residentStatus?.selectedId ?? null };
}

/** 共享账号弹窗会出现在不同页面；只有主站品牌页才补 Brand V1 作用域，
 *  避免独立工具（如伴侣小窗）被奶油纸面弹窗打断原有主题。 */
function accountBrandScope() {
  if (typeof document === "undefined") return undefined;
  return document.querySelector('#main-content[data-niu-brand="v1"]') ? "v1" : undefined;
}

export function AccountDialog({ title, children, onClose, priority = MODAL_PRIORITY.account }: { title: string; children: ReactNode; onClose: () => void; priority?: number }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const visible = useModalPriority(priority);
  useEffect(() => {
    if (!visible) return;
    const dialog = ref.current;
    dialog?.showModal();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { dialog?.close(); document.body.style.overflow = previousOverflow; };
  }, [visible]);
  if (!visible) return null;
  return createPortal(
    <dialog ref={ref} className="account-dialog" data-niu-brand={accountBrandScope()} aria-labelledby={titleId} onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <header><h2 id={titleId}>{title}</h2><button type="button" className="account-icon" aria-label="关闭" title="关闭" onClick={onClose}><X size={20} /></button></header>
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

export function AccountLoginDialog({ onClose, returnTo = "/account", onSignedIn }: { onClose: () => void; returnTo?: string; onSignedIn?: () => void }) {
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [account, setAccount] = useState<AccountState | null>(null);
  const [publicNumber, setPublicNumber] = useState<number | null>(null);
  const code = useCodeSender();
  // Default callers navigate after login; games can retain an in-memory run via a callback.
  const enterAccount = () => { if (onSignedIn) onSignedIn(); else window.location.assign(returnTo.startsWith("/") && !returnTo.startsWith("//") ? returnTo : "/account"); };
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
    void fetchAccountState<AccountState>()
      .then((state) => { if (active && state.enabled && !state.user) setOpen(true); })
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
  const pathname = usePathname();
  const returnTo = pathname === "/map" ? "/map" : "/account";
  const [state, setState] = useState<AccountState | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => { let active = true; void fetchAccountState<AccountState>().then((data) => { if (active) setState(data); }).catch(() => {}); return () => { active = false; }; }, []);
  useEffect(() => {
    const changed = (event: Event) => {
      invalidateAccountCache();
      setState((current) => updateAvatar(current, (event as CustomEvent<{ avatarUrl: string }>).detail.avatarUrl));
    };
    const accountChanged = () => {
      void fetchAccountState<AccountState>({ force: true }).then((data) => setState(data)).catch(() => {});
    };
    window.addEventListener(ACCOUNT_AVATAR_EVENT, changed);
    window.addEventListener(ACCOUNT_STATE_CHANGED_EVENT, accountChanged);
    return () => {
      window.removeEventListener(ACCOUNT_AVATAR_EVENT, changed);
      window.removeEventListener(ACCOUNT_STATE_CHANGED_EVENT, accountChanged);
    };
  }, []);
  if (variant === "avatar") {
    if (!state) return <span className="nav-account-placeholder" aria-hidden="true" />;
    if (!state.enabled) return <Link href="/account" className="nav-account-entry" aria-label="用户入口" title="用户入口"><UserRound size={21} /></Link>;
    return <>{state.user
      ? <Link href="/account" className="nav-account-entry" aria-label="我的账号" title="我的账号"><AccountAvatarContent avatarUrl={state.user.avatarUrl} sizes="40px" placeholderSize={21} /></Link>
      : <button type="button" className="nav-account-entry" aria-label="邮箱登录" title="邮箱登录" onClick={() => setOpen(true)}><UserRound size={21} /></button>}
      {open && <AccountLoginDialog returnTo={returnTo} onClose={() => setOpen(false)} />}
    </>;
  }
  if (!state?.enabled) return null;
  return <>{state.user ? <Link href="/account" className="nav-bubble"><span className="nav-account-mini"><AccountAvatarContent avatarUrl={state.user.avatarUrl} sizes="22px" placeholderSize={16} /></span>我的账号</Link> : <button type="button" className="nav-bubble" onClick={() => setOpen(true)}><LogIn size={16} />邮箱登录</button>}{open && <AccountLoginDialog returnTo={returnTo} onClose={() => setOpen(false)} />}</>;
}

type AccountItem = { id: string; title?: string; content?: string; nickname?: string; status?: string; score?: number; createdAt: string };
type AccountView = "activity" | "passport" | "points" | "security";

const accountViews = [
  { id: "passport", label: "我的通行证", description: "查看你的牛棚身份凭证", icon: BadgeCheck },
  { id: "activity", label: "我的互动", description: "查看和管理站内记录", icon: MessageSquareText },
  { id: "points", label: "积分体系", description: "了解积分获取方式与规则", icon: Coins },
  { id: "security", label: "账号与安全", description: "登录设备与账号注销", icon: ShieldCheck },
] satisfies { id: AccountView; label: string; description: string; icon: typeof MessageSquareText }[];

function ResidentStatusPicker({ totalDays, selectedId, disabled, onChange }: {
  totalDays: number;
  selectedId: ResidentStatusId | null;
  disabled: boolean;
  onChange: (id: ResidentStatusId | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const highest = getHighestUnlockedResidentStatus(totalDays);
  const next = getNextResidentStatus(totalDays);
  const displayed = RESIDENT_STATUSES.find((status) => status.id === selectedId && totalDays >= status.unlockDays) ?? highest;

  function choose(id: ResidentStatusId | null) {
    onChange(id);
    setOpen(false);
    triggerRef.current?.focus();
  }

  useEffect(() => {
    if (!open) return;
    function closeOnOutside(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setOpen(false);
      triggerRef.current?.focus();
    }
    document.addEventListener("pointerdown", closeOnOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  return <div ref={rootRef} className="account-resident-picker">
    <button ref={triggerRef} type="button" className={`account-resident-trigger${open ? " is-open" : ""}`} aria-haspopup="dialog" aria-expanded={open} aria-controls="account-resident-popover" disabled={disabled} onClick={() => setOpen((value) => !value)}>
      <span>{displayed.label}</span><ChevronDown size={18} aria-hidden="true" />
    </button>
    <div id="account-resident-popover" className={`account-resident-popover${open ? " is-open" : ""}`} role="dialog" aria-label="选择居民身份" aria-hidden={!open}>
      <div className="account-resident-auto-row">
        <div><strong>自动使用最新身份</strong><small>解锁新身份后自动更新展示身份</small></div>
        <button type="button" role="switch" className={`account-resident-switch${selectedId === null ? " is-on" : ""}`} aria-label="自动使用最新身份" aria-checked={selectedId === null} disabled={disabled} onClick={() => choose(selectedId === null ? highest.id : null)}><span /></button>
      </div>
      <div className="account-resident-list" aria-label="居民身份等级">
        {RESIDENT_STATUSES.map((status) => {
          const unlocked = totalDays >= status.unlockDays;
          const current = displayed.id === status.id;
          const detail = `${status.unlockDays} 天解锁`;
          return unlocked
            ? <button key={status.id} type="button" className={`account-resident-choice${current ? " is-current" : ""}`} aria-current={current ? "true" : undefined} disabled={disabled} onClick={() => choose(status.id)}>
              <span className="account-resident-choice-mark" aria-hidden="true">{current ? "●" : ""}</span>
              <span className="account-resident-choice-copy"><strong>{status.label}</strong><small>{detail}</small></span>
              {current && <em>当前使用</em>}
            </button>
            : <div key={status.id} className="account-resident-choice is-locked" aria-disabled="true">
              <LockKeyhole size={15} aria-hidden="true" />
              <span className="account-resident-choice-copy"><strong>{status.label}</strong><small>{detail}</small></span>
              {next?.id === status.id && <em>还差 {next.remainingDays} 天</em>}
            </div>;
        })}
      </div>
    </div>
  </div>;
}

export function AccountPanel() {
  const [state, setState] = useState<AccountState | null>(null);
  const [view, setView] = useState<AccountView>("passport");
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const [section, setSection] = useState<Section>("notes");
  const [page, setPage] = useState(0);
  const [items, setItems] = useState<AccountItem[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [editingAvatar, setEditingAvatar] = useState(false);
  const [permitNameState, setPermitNameState] = useState<PermitState | null>(null);
  const [permitSaveStatus, setPermitSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [permitSaveError, setPermitSaveError] = useState("");
  const [honorLibraryOpen, setHonorLibraryOpen] = useState(false);
  const [shareDialogOpen, setShareDialogOpen] = useState(false);
  const honorLibraryTriggerRef = useRef<HTMLButtonElement>(null);
  const [otp, setOtp] = useState("");
  const [revision, setRevision] = useState(0);
  const code = useCodeSender();
  const userId = state?.user?.id;
  const permitName = state?.user && permitNameState?.userId === state.user.id
    ? permitNameState
    : null;
  const isNameDirty = Boolean(permitName && permitName.draftName !== permitName.savedName);
  const isHonorDirty = Boolean(permitName && (permitName.draftHonors.length !== permitName.savedHonors.length || permitName.draftHonors.some((honor, index) => honor.id !== permitName.savedHonors[index]?.id)));
  const isAddressDirty = Boolean(permitName && permitName.draftNiuAddress !== permitName.savedNiuAddress);
  const isResidentStatusDirty = Boolean(permitName && permitName.draftResidentStatusId !== permitName.savedResidentStatusId);
  const isPermitDirty = isNameDirty || isHonorDirty || isAddressDirty || isResidentStatusDirty;
  const availableHonors = state?.honors?.collection ?? [];
  const residentStatus = state?.residentStatus;
  const draftResidentStatusLabel = permitName?.draftResidentStatusId
    ? residentStatus?.unlocked.find((status) => status.id === permitName.draftResidentStatusId)?.label
    : residentStatus?.unlocked.at(-1)?.label;
  const mapAddress = mapResidenceAddress(state?.user?.locationProvince, state?.user?.locationCity);
  const permitAddressChoices = [
    ...(mapAddress ? [{ value: mapAddress, label: mapAddress }] : []),
    ...NIU_RESIDENCES.filter((residence) => residence !== mapAddress).map((residence) => ({ value: residence, label: residence })),
  ];
  if (permitName && !permitAddressChoices.some((choice) => choice.value === permitName.draftNiuAddress)) {
    permitAddressChoices.unshift({ value: permitName.draftNiuAddress, label: permitName.draftNiuAddress });
  }
  function avatarSaved(avatarUrl: string) {
    setState((current) => updateAvatar(current, avatarUrl));
    window.dispatchEvent(new CustomEvent(ACCOUNT_AVATAR_EVENT, { detail: { avatarUrl } }));
    setEditingAvatar(false);
  }
  async function refresh() { setState(await requestJson("/api/account")); setRevision((value) => value + 1); }
  async function savePermit() {
    if (!permitName || !isPermitDirty || permitSaveStatus === "saving") return;
    setPermitSaveStatus("saving");
    setPermitSaveError("");
    let savedAnyField = false;
    try {
      let savedName = permitName.savedName;
      if (isNameDirty) {
        const result = await requestJson("/api/account", { action: "update-name", name: permitName.draftName }) as { name: string };
        savedAnyField = true;
        invalidateAccountCache();
        savedName = result.name;
        setState((current) => current?.user ? { ...current, user: { ...current.user, name: result.name } } : current);
        setPermitNameState((current) => current?.userId === permitName.userId ? { ...current, savedName: result.name, draftName: result.name } : current);
      }
      let savedHonors = permitName.savedHonors;
      if (isHonorDirty) {
        const result = await requestJson("/api/account", { action: "update-honor-display", honorIds: permitName.draftHonors.map((honor) => honor.id) }) as { honorIds: string[] };
        savedAnyField = true;
        invalidateAccountCache();
        savedHonors = result.honorIds
          .map((id) => state?.honors?.collection.find((honor) => honor.id === id && honor.owned))
          .filter((honor): honor is AccountHonorCollectionItem => Boolean(honor));
        setState((current) => current?.honors ? { ...current, honors: { ...current.honors, display: result.honorIds } } : current);
        setPermitNameState((current) => current?.userId === permitName.userId ? { ...current, savedHonors, draftHonors: [...savedHonors] } : current);
      }
      let savedResidentStatusId = permitName.savedResidentStatusId;
      if (isResidentStatusDirty) {
        const result = await requestJson("/api/account", { action: "update-resident-status", selectedResidentStatusId: permitName.draftResidentStatusId }) as { residentStatus: ResidentStatusState };
        savedAnyField = true;
        invalidateAccountCache();
        savedResidentStatusId = result.residentStatus.selectedId;
        setState((current) => current ? { ...current, residentStatus: result.residentStatus } : current);
        setPermitNameState((current) => current?.userId === permitName.userId ? { ...current, savedResidentStatusId, draftResidentStatusId: savedResidentStatusId } : current);
      }
      let savedNiuAddress = permitName.savedNiuAddress;
      if (isAddressDirty) {
        const result = await requestJson("/api/account", { action: "update-niu-address", niuAddress: permitName.draftNiuAddress }) as { niuAddress: string };
        savedAnyField = true;
        invalidateAccountCache();
        savedNiuAddress = result.niuAddress;
        setState((current) => current?.user ? { ...current, user: { ...current.user, niuAddress: result.niuAddress } } : current);
        setPermitNameState((current) => current?.userId === permitName.userId ? { ...current, savedNiuAddress: result.niuAddress, draftNiuAddress: result.niuAddress } : current);
      }
      setPermitNameState({ ...permitName, savedName, draftName: savedName, savedHonors, draftHonors: [...savedHonors], savedNiuAddress, draftNiuAddress: savedNiuAddress, savedResidentStatusId, draftResidentStatusId: savedResidentStatusId });
      setPermitSaveStatus("saved");
    } catch (error) {
      setPermitSaveError(errorMessage(error));
      setPermitSaveStatus("error");
    } finally {
      if (savedAnyField) {
        notifyAccountStateChanged();
      }
    }
  }
  useEffect(() => { let active = true; void requestJson("/api/account").then((data: AccountState) => { if (active) { setState(data); if (data.user) setPermitNameState((current) => current?.userId === data.user!.id ? current : initialPermitState(data.user!, data.honors, data.residentStatus)); setLoading(false); } }).catch((error) => { if (active) { setError(errorMessage(error)); setLoading(false); } }); return () => { active = false; }; }, []);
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
      notifyAccountStateChanged();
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
        <button type="button" className="account-avatar" aria-label="更换头像" title="更换头像" onClick={() => setEditingAvatar(true)}>
          <AccountAvatarContent avatarUrl={state.user.avatarUrl} sizes="44px" placeholderSize={24} />
        </button>
        <div><h1>我的账号</h1><p className="account-email">{state.user.email}</p><p className="account-number-inline">NIU ID <strong>{state.user.publicNumber}</strong></p></div>
      </header>
      <nav className="account-nav" aria-label="账号页面">
        {state.user.role === "admin" && <Link className="account-nav-item" href="/manage/comments"><span><strong>管理后台</strong><small>审核与站点运营</small></span></Link>}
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
      {view !== "passport" && <header className="account-view-header">
        <div>
          <p>账号中心</p>
          <h2>{currentView.label}</h2>
          <span>{currentView.description}</span>
        </div>
        {view === "activity" && <label className="account-view-filter">内容类型<select value={section} onChange={(event) => { setSection(event.target.value as Section); setPage(0); setItems([]); setLoading(true); setError(""); }}>{Object.entries(sections).map(([key, title]) => <option key={key} value={key}>{title}</option>)}</select></label>}
      </header>}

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

      {view === "passport" && permitName && <section className="account-band account-passport-band">
        <section className="account-permit-editor" aria-labelledby="account-permit-editor-title">
          <header><small>EDIT RESIDENCE PERMIT</small><div className="account-permit-title-row"><h2 id="account-permit-editor-title">编辑居住许可</h2>{isPermitDirty && <button type="button" className="account-permit-reset" disabled={permitSaveStatus === "saving"} onClick={() => {
            setPermitNameState({ ...permitName, draftName: permitName.savedName, draftHonors: [...permitName.savedHonors], draftNiuAddress: permitName.savedNiuAddress, draftResidentStatusId: permitName.savedResidentStatusId });
            setPermitSaveStatus("idle");
            setPermitSaveError("");
          }}>取消修改</button>}</div><p>修改你的通行证展示信息</p></header>
          <label htmlFor="account-permit-name"><span>居民昵称</span><input id="account-permit-name" value={permitName.draftName} maxLength={32} disabled={permitSaveStatus === "saving"} onChange={(event) => {
            setPermitNameState({ ...permitName, draftName: event.target.value });
            setPermitSaveStatus("idle");
            setPermitSaveError("");
          }} /></label>
          <section className="account-permit-address" aria-labelledby="account-permit-address-title">
            <header><div><strong id="account-permit-address-title">牛棚住址</strong><small>NIU ADDRESS</small></div></header>
            <div className="account-permit-address-field">
              <select aria-label="选择牛棚住址" value={permitName.draftNiuAddress} disabled={permitSaveStatus === "saving"} onChange={(event) => {
                setPermitNameState({ ...permitName, draftNiuAddress: event.target.value });
                setPermitSaveStatus("idle");
                setPermitSaveError("");
              }}>{permitAddressChoices.map((choice) => <option key={choice.value} value={choice.value}>{choice.label}</option>)}</select>
              <button type="button" aria-label="随机换一个牛棚住址" disabled={permitSaveStatus === "saving"} onClick={() => {
                setPermitNameState({ ...permitName, draftNiuAddress: randomNiuResidence(permitName.draftNiuAddress) });
                setPermitSaveStatus("idle");
                setPermitSaveError("");
              }}><Shuffle size={15} aria-hidden="true" />换一个</button>
            </div>
            <small>{mapAddress ? `可使用地图页填写的地址（${mapAddress}），或选择一个预设牛棚住址。` : "尚未在牛棚地图填写地址，可选择一个预设牛棚住址。"}</small>
          </section>
          {residentStatus && <section className="account-permit-resident-status" aria-labelledby="account-permit-resident-status-title">
            <header><div><strong id="account-permit-resident-status-title">居民身份</strong></div><span>累计签到 {residentStatus.totalCheckinDays} 天</span></header>
            <ResidentStatusPicker totalDays={residentStatus.totalCheckinDays} selectedId={permitName.draftResidentStatusId} disabled={permitSaveStatus === "saving"} onChange={(id) => {
              setPermitNameState({ ...permitName, draftResidentStatusId: id });
              setPermitSaveStatus("idle");
              setPermitSaveError("");
            }} />
          </section>}
          <div className="account-permit-editor-actions">
            <button ref={honorLibraryTriggerRef} type="button" className="account-secondary account-permit-honor-manage" aria-haspopup="dialog" onClick={() => setHonorLibraryOpen(true)}><Library size={16} aria-hidden="true" />管理荣誉展示 <span>{permitName.draftHonors.length} / 8</span></button>
            <button type="button" className="account-permit-save" disabled={!isPermitDirty || permitSaveStatus === "saving"} onClick={() => void savePermit()}>{permitSaveStatus === "saving" ? "正在保存…" : "保存所有信息"}</button>
            <button type="button" className="account-permit-share account-secondary" onClick={() => setShareDialogOpen(true)}><Share2 size={15} aria-hidden="true" />分享我的居住许可</button>
          </div>
          {permitSaveStatus === "saved" && <p className="account-permit-saved" role="status">已保存</p>}
          {permitSaveError && <p className="account-error" role="alert">{permitSaveError}</p>}
        </section>
        <div className="account-passport-preview">
          <AccountPassport email={state.user.email} memberName={permitName.draftName} niuAddress={permitName.draftNiuAddress} honors={permitName.draftHonors} publicNumber={state.user.publicNumber} joinedAt={state.user.joinedAt} residentStatusLabel={draftResidentStatusLabel ?? ""} avatarUrl={state.user.avatarUrl || undefined} onAvatarClick={() => setEditingAvatar(true)} />
        </div>
      </section>}

      {view === "points" && <AccountPointsGuide />}

      {view === "security" && <section className="account-band">
        <AccountLiveCheckin userId={state.user.id} />
        <h3>登录设备</h3>
        <p>退出当前浏览器，或撤销此账号在所有设备上的登录状态。</p>
        <div className="account-actions"><button disabled={busy} onClick={() => void run({ action: "sign-out", all: false }, true)}><LogOut size={17} />退出当前设备</button><button disabled={busy} className="account-secondary" onClick={() => { if (window.confirm("退出所有设备，包括当前设备？")) void run({ action: "sign-out", all: true }, true); }}>退出全部设备</button></div>
        <div className="account-danger-zone"><h3>注销账号</h3><p>永久删除账号及其全部站内内容，此操作无法恢复。</p><button className="account-danger" disabled={busy} onClick={() => { setError(""); setDeleting(true); }}>注销账号</button></div>
      </section>}

      {error && !deleting && <p role="alert" className="account-error">{error}</p>}
    </main>
    {deleting && <AccountDialog title="永久注销账号" onClose={() => { if (!busy) setDeleting(false); }}><p>账号及其全部留言、便利贴、评分、点赞、收藏和赛事预测将永久删除。所有设备会退出登录，删除后无法恢复。</p><p>未合并的匿名记录不在删除范围内。</p><p className="account-email">{state.user.email}</p><button disabled={code.sending || code.remaining > 0 || busy} onClick={() => { setError(""); void code.send(state.user!.email).catch((error) => setError(errorMessage(error))); }}><Mail size={17} />{code.remaining ? `${code.remaining} 秒后重新发送` : "发送邮箱验证码"}</button><form onSubmit={(event) => { event.preventDefault(); void run({ action: "delete-account", otp }, true); }}><label>验证码<input inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" required maxLength={6} value={otp} onChange={(event) => setOtp(event.target.value.replace(/\D/g, ""))} /></label><button className="account-danger" disabled={busy} type="submit"><Trash2 size={17} />{busy ? "正在删除…" : "验证并永久注销"}</button></form>{error && <p role="alert" className="account-error">{error}</p>}</AccountDialog>}
    {state.revealNumber && <NumberRevealDialog publicNumber={state.user.publicNumber} onDone={() => setState((current) => current ? { ...current, revealNumber: false } : current)} />}
    {editingAvatar && <AccountAvatarEditor onClose={() => setEditingAvatar(false)} onSaved={avatarSaved} />}
    {honorLibraryOpen && permitName && <AccountHonorLibraryDialog availableHonors={availableHonors} selectedHonors={permitName.draftHonors} maxSelections={8} onClose={() => setHonorLibraryOpen(false)} onApply={(honors) => {
      setPermitNameState({ ...permitName, draftHonors: honors });
      setPermitSaveStatus("idle");
      setPermitSaveError("");
      setHonorLibraryOpen(false);
    }} />}
    {shareDialogOpen && permitName && <AccountShareDialog email={state.user.email} memberName={permitName.draftName} niuAddress={permitName.draftNiuAddress} honors={permitName.draftHonors} publicNumber={state.user.publicNumber} joinedAt={state.user.joinedAt} residentStatusLabel={draftResidentStatusLabel ?? ""} avatarUrl={state.user.avatarUrl || undefined} onAvatarClick={() => setEditingAvatar(true)} onClose={() => setShareDialogOpen(false)} />}
  </div>;
}
