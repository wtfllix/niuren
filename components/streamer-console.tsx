"use client";

import { useCallback, useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from "react";
import {
  ChevronRight,
  CircleDollarSign,
  Eye,
  EyeOff,
  Gift,
  Maximize2,
  MessageCircle,
  MoreHorizontal,
  Pause,
  Play,
  RefreshCw,
  Search,
  Sun,
  X,
} from "lucide-react";
import {
  parseSseJson,
  parseStudioChatEvent,
  parseStudioGiftEvent,
  parseStudioPaidSnapshot,
} from "@/lib/danmu/studio-events";
import { initialStudioState, studioReducer } from "@/lib/danmu/studio-state";
import type { StudioState } from "@/lib/danmu/studio-state";
import type {
  StudioBootstrapResponse,
  StudioChatEvent,
  StudioConnectionState,
  StudioFeedItem,
  StudioGiftEvent,
  StudioPaidMessage,
} from "@/lib/danmu/studio-types";

type WakeLockSentinelLike = EventTarget & { released: boolean; release(): Promise<void> };
type WakeLockNavigator = Navigator & { wakeLock?: { request(type: "screen"): Promise<WakeLockSentinelLike> } };
type WakeStatus = "off" | "on" | "unsupported" | "denied";
type StudioDrawer = "details" | "paid" | "gift" | null;

const desktopQuery = "(min-width: 1024px)";

function subscribeDesktop(callback: () => void) {
  const media = window.matchMedia(desktopQuery);
  media.addEventListener("change", callback);
  return () => media.removeEventListener("change", callback);
}

function getDesktopSnapshot() {
  return window.matchMedia(desktopQuery).matches;
}

const connectionLabels: Record<StudioConnectionState, string> = {
  connecting: "连接中",
  open: "实时",
  reconnecting: "重连中",
  resyncing: "同步中",
  offline: "离线",
};

const STUDIO_RECONNECT_DELAY_MS = 3_000;
const STUDIO_VISIBILITY_STORAGE_KEY = "studio-visibility-v1";
const STUDIO_DEMO_VISIBILITY_STORAGE_KEY = "studio-demo-visibility-v1";
type StudioVisibility = { paid: boolean; gift: boolean };

const timeFormatter = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});

function relativeTime(value: string | number | null, now: number) {
  if (value === null) return "暂无消息";
  const time = typeof value === "number" ? value : Date.parse(value);
  if (!Number.isFinite(time)) return "时间未知";
  const seconds = Math.max(0, Math.floor((now - time) / 1_000));
  if (seconds < 5) return "刚刚";
  if (seconds < 60) return `${seconds}秒前`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}分钟前`;
  return timeFormatter.format(new Date(time));
}

function paidSecondsLeft(item: StudioPaidMessage, now: number) {
  return Math.max(0, Math.ceil((Date.parse(item.display.expireAt) - now) / 1_000));
}

function connectionDescription(connection: StudioConnectionState) {
  if (connection === "reconnecting") return "网络波动，内容会保留并自动重连";
  if (connection === "resyncing") return "增量可能不完整，正在恢复最新状态";
  if (connection === "offline") return "实时连接已停止";
  return null;
}

function PaidCard({ item, now, compact = false, onAcknowledge }: {
  item: StudioPaidMessage;
  now: number;
  compact?: boolean;
  onAcknowledge(): void;
}) {
  return <button
    type="button"
    className={`studio-paid-card ${compact ? "is-compact" : "is-full"}`}
    onClick={onAcknowledge}
    aria-label={`标记已回复：${item.sender.name}的上头条`}
    title="标记已回复"
  >
    <span className="studio-paid-head"><strong>上头条</strong><span><CircleDollarSign size={16} aria-hidden="true" />{item.payment.huyaCoin.toLocaleString("zh-CN")} 虎牙币</span></span>
    <span className="studio-paid-content">{item.content}</span>
    <span className="studio-paid-foot"><span>{item.sender.name}</span><b>{paidSecondsLeft(item, now)}s</b></span>
  </button>;
}

function GiftCard({ event, compact = false, dense = false }: { event: StudioGiftEvent; compact?: boolean; dense?: boolean }) {
  return <article className={`studio-gift-card${compact ? " is-compact" : ""}${dense ? " is-dense" : ""}`}>
    <Gift size={20} aria-hidden="true" />
    <div><strong>大额礼物 · {event.sender.name}</strong><p>{event.gift.name} × {event.gift.count}</p></div>
    <b>{event.gift.totalHuyaCoin.toLocaleString("zh-CN")} 币</b>
  </article>;
}

function FeedRow({ item, now }: { item: StudioFeedItem; now: number }) {
  if (item.eventType === "system") {
    return <div className="studio-system-divider" role="status"><span />{item.content}<span /></div>;
  }
  if (item.eventType === "gift") {
    return <article className="studio-feed-row is-gift">
      <div className="studio-feed-meta"><strong>{item.sender.name}</strong><span>大额礼物</span><time>{relativeTime(item.occurredAt, now)}</time></div>
      <p>{item.gift.name} × {item.gift.count} · {item.gift.totalHuyaCoin.toLocaleString("zh-CN")} 虎牙币</p>
    </article>;
  }
  return <article className="studio-feed-row">
    <div className="studio-feed-meta">
      <strong>{item.sender.name}</strong>
      {item.fanBadge ? <span>{item.fanBadge.name} {item.fanBadge.level}</span> : null}
      <time>{relativeTime(item.occurredAt, now)}</time>
    </div>
    <p>{item.content}</p>
  </article>;
}

export function StreamerConsole({ demoSeed }: { demoSeed?: StudioState }) {
  const isDesktop = useSyncExternalStore(subscribeDesktop, getDesktopSnapshot, () => false);
  const [state, dispatch] = useReducer(studioReducer, demoSeed ?? initialStudioState);
  const [now, setNow] = useState(() => demoSeed?.lastBusinessEventAt ?? Date.now());
  const [retryKey, setRetryKey] = useState(0);
  const [activeDrawer, setActiveDrawer] = useState<StudioDrawer>(null);
  const [query, setQuery] = useState("");
  const [wakeStatus, setWakeStatus] = useState<WakeStatus>("off");
  const [fullscreenSupported, setFullscreenSupported] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [debugEnabled, setDebugEnabled] = useState(false);
  const [debugLines, setDebugLines] = useState<string[]>([]);
  const [visibility, setVisibility] = useState<StudioVisibility>({ paid: true, gift: true });
  const visibilityStorageKey = demoSeed ? STUDIO_DEMO_VISIBILITY_STORAGE_KEY : STUDIO_VISIBILITY_STORAGE_KEY;
  const rootRef = useRef<HTMLDivElement>(null);
  const eventSourceRef = useRef<EventSource | null>(null);
  const bootstrapControllerRef = useRef<AbortController | null>(null);
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);
  const wakeWantedRef = useRef(false);
  const drawerCloseRef = useRef<HTMLButtonElement>(null);
  const demoEventIdRef = useRef(0);

  const addDebug = useCallback((line: string) => {
    if (process.env.NODE_ENV !== "development") return;
    setDebugLines((current) => [line, ...current].slice(0, 80));
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const saved = JSON.parse(window.localStorage.getItem(visibilityStorageKey) ?? "null") as Partial<StudioVisibility> | null;
        if (saved && typeof saved.paid === "boolean" && typeof saved.gift === "boolean") {
          setVisibility({ paid: saved.paid, gift: saved.gift });
        }
      } catch { /* Storage may be unavailable in private browsing. */ }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [visibilityStorageKey]);

  function toggleVisibility(kind: keyof StudioVisibility) {
    const next = { ...visibility, [kind]: !visibility[kind] };
    setVisibility(next);
    try { window.localStorage.setItem(visibilityStorageKey, JSON.stringify(next)); }
    catch { /* Keep the in-memory choice when storage is unavailable. */ }
  }

  const loadBootstrap = useCallback(async () => {
    if (demoSeed) return;
    bootstrapControllerRef.current?.abort();
    const controller = new AbortController();
    bootstrapControllerRef.current = controller;
    try {
      const response = await fetch("/api/v1/danmu/studio/bootstrap", {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!response.ok) throw new Error("基础信息暂时不可用");
      dispatch({ type: "bootstrap", value: await response.json() as StudioBootstrapResponse });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      dispatch({ type: "bootstrap_error", message: "详情暂时不可用，实时消息不受影响" });
    } finally {
      if (bootstrapControllerRef.current === controller) bootstrapControllerRef.current = null;
    }
  }, [demoSeed]);

  useEffect(() => {
    const debugTimer = window.setTimeout(() => setDebugEnabled(process.env.NODE_ENV === "development"
      && new URLSearchParams(window.location.search).get("studioDebug") === "1"), 0);
    void loadBootstrap();
    return () => {
      window.clearTimeout(debugTimer);
      bootstrapControllerRef.current?.abort();
    };
  }, [loadBootstrap]);

  useEffect(() => {
    if (demoSeed) return;
    if (typeof EventSource === "undefined") {
      dispatch({ type: "connection", state: "offline" });
      return;
    }
    dispatch({ type: "connection", state: retryKey === 0 ? "connecting" : "reconnecting" });
    const source = new EventSource("/api/v1/danmu/studio/stream");
    let retryTimer: number | null = null;
    eventSourceRef.current = source;

    source.onopen = () => {
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer);
        retryTimer = null;
      }
      dispatch({ type: "connection", state: "open" });
      addDebug("CONNECTED");
    };
    source.onerror = () => {
      const nextState = source.readyState === EventSource.CLOSED ? "offline" : "reconnecting";
      dispatch({ type: "connection", state: nextState });
      addDebug(nextState === "offline" ? "OFFLINE" : "RECONNECTING");
      if (source.readyState === EventSource.CLOSED && retryTimer === null) {
        retryTimer = window.setTimeout(() => {
          retryTimer = null;
          setRetryKey((value) => value + 1);
        }, STUDIO_RECONNECT_DELAY_MS);
      }
    };
    source.addEventListener("chat", (raw) => {
      const message = raw as MessageEvent<string>;
      const event = parseStudioChatEvent(parseSseJson(message.data), message.lastEventId);
      if (!event) return addDebug("[chat] INVALID");
      dispatch({ type: "event", event, receivedAt: Date.now() });
      addDebug(`[chat] ${event.sender.name}: ${event.content}`);
    });
    source.addEventListener("gift", (raw) => {
      const message = raw as MessageEvent<string>;
      const event = parseStudioGiftEvent(parseSseJson(message.data), message.lastEventId);
      if (!event) return addDebug("[gift] INVALID");
      dispatch({ type: "event", event, receivedAt: Date.now() });
      addDebug(`[gift] ${event.sender.name}: ${event.gift.name} ${event.gift.totalHuyaCoin}`);
    });
    source.addEventListener("paid_message_snapshot", (raw) => {
      const message = raw as MessageEvent<string>;
      const items = parseStudioPaidSnapshot(parseSseJson(message.data));
      if (!items) return addDebug("[paid] INVALID");
      dispatch({ type: "paid_snapshot", items, receivedAt: Date.now() });
      addDebug(`[paid] active=${items.length}`);
    });
    source.addEventListener("reset", () => {
      dispatch({ type: "reset", at: Date.now() });
      addDebug("[reset]");
      void loadBootstrap().finally(() => dispatch({ type: "resync_complete" }));
    });

    return () => {
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      source.close();
      if (eventSourceRef.current === source) eventSourceRef.current = null;
    };
  }, [addDebug, demoSeed, loadBootstrap, retryKey]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const nextNow = Date.now();
      setNow(nextNow);
      dispatch({ type: "expire", now: nextNow });
    }, 1_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let previous = false;
    const update = () => {
      const locked = window.scrollY > 80;
      if (locked === previous) return;
      previous = locked;
      dispatch({ type: "reading_lock", value: locked });
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);

  const requestWakeLock = useCallback(async () => {
    const wakeLock = (navigator as WakeLockNavigator).wakeLock;
    if (!wakeLock) return setWakeStatus("unsupported");
    try {
      const sentinel = await wakeLock.request("screen");
      wakeLockRef.current = sentinel;
      setWakeStatus("on");
      sentinel.addEventListener("release", () => {
        if (wakeLockRef.current === sentinel) wakeLockRef.current = null;
        setWakeStatus("off");
      }, { once: true });
    } catch {
      setWakeStatus("denied");
    }
  }, []);

  useEffect(() => {
    const supportTimer = window.setTimeout(() => {
      if (!(navigator as WakeLockNavigator).wakeLock) setWakeStatus("unsupported");
    }, 0);
    const onVisibility = () => {
      if (document.visibilityState === "visible" && wakeWantedRef.current && !wakeLockRef.current) {
        void requestWakeLock();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearTimeout(supportTimer);
      document.removeEventListener("visibilitychange", onVisibility);
      wakeWantedRef.current = false;
      void wakeLockRef.current?.release();
    };
  }, [requestWakeLock]);

  useEffect(() => {
    const supported = Boolean(rootRef.current?.requestFullscreen && document.exitFullscreen);
    setFullscreenSupported(supported);
    const onChange = () => setIsFullscreen(document.fullscreenElement === rootRef.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  useEffect(() => {
    if (!activeDrawer) return;
    const body = document.body;
    const html = document.documentElement;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const scrollY = window.scrollY;
    const previousBodyPosition = body.style.position;
    const previousBodyTop = body.style.top;
    const previousBodyWidth = body.style.width;
    const previousHtmlOverflow = html.style.overflow;
    body.style.position = "fixed";
    body.style.top = `-${scrollY}px`;
    body.style.width = "100%";
    html.style.overflow = "hidden";
    drawerCloseRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setActiveDrawer(null);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      body.style.position = previousBodyPosition;
      body.style.top = previousBodyTop;
      body.style.width = previousBodyWidth;
      html.style.overflow = previousHtmlOverflow;
      const previousScrollBehavior = html.style.scrollBehavior;
      html.style.scrollBehavior = "auto";
      window.scrollTo(0, scrollY);
      html.style.scrollBehavior = previousScrollBehavior;
      previousFocus?.focus();
    };
  }, [activeDrawer]);

  const filteredFeed = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase();
    return state.feed.filter((item) => {
      if (item.eventType === "gift" && !visibility.gift) return false;
      if (!normalized) return true;
      if (item.eventType === "system") return item.content.includes(normalized);
      if (item.eventType === "gift") return `${item.sender.name} ${item.gift.name}`.toLocaleLowerCase().includes(normalized);
      return `${item.sender.name} ${item.content}`.toLocaleLowerCase().includes(normalized);
    });
  }, [query, state.feed, visibility.gift]);

  const paidLimit = isDesktop ? 3 : 2;
  const giftLimit = isDesktop ? 3 : 1;
  const visiblePaid = state.paidMessages.slice(0, paidLimit);
  const visibleGifts = state.priorityGifts.slice(0, giftLimit);
  const latestGift = state.priorityGifts[0]?.event ?? null;
  const visiblePendingCount = state.pending.filter((item) => item.eventType !== "gift" || visibility.gift).length;
  const statusDescription = connectionDescription(state.connection);
  const desktopPaused = state.connection === "open" && state.paused;

  function manualRetry() {
    eventSourceRef.current?.close();
    dispatch({ type: "connection", state: "connecting" });
    setRetryKey((value) => value + 1);
  }

  function mergePending() {
    dispatch({ type: "merge_pending" });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function addDemoChat() {
    if (!demoSeed) return;
    const sequence = ++demoEventIdRef.current;
    const event: StudioChatEvent = {
      eventType: "chat", priority: "normal", id: `demo-live-chat-${sequence}`,
      sourceMessageId: `demo-live-source-${sequence}`, sourcePushMessageId: null,
      roomId: "116864", sessionId: "demo-session", occurredAt: new Date().toISOString(),
      sender: { uid: "demo-new-chat", name: "新观众", avatar: null },
      content: sequence % 2 ? "主播好！这条新弹幕能看到吗？" : "看到了，工作台更新得很及时！",
      fanBadge: null,
    };
    dispatch({ type: "event", event, receivedAt: Date.now() });
    setActiveDrawer(null);
  }

  function addDemoGift() {
    if (!demoSeed) return;
    const sequence = ++demoEventIdRef.current;
    const event: StudioGiftEvent = {
      eventType: "gift", priority: "important", id: `demo-live-gift-${sequence}`,
      occurredAt: new Date().toISOString(),
      sender: { uid: "demo-new-gift", name: "热心观众", avatar: null },
      gift: { itemType: 14, name: "金魔法杖", count: 1, totalHuyaCoin: 1_000 },
    };
    dispatch({ type: "event", event, receivedAt: Date.now() });
    setActiveDrawer(null);
  }

  function addDemoPaid() {
    if (!demoSeed) return;
    const sequence = ++demoEventIdRef.current;
    const item: StudioPaidMessage = {
      sourceMessageId: `demo-live-paid-${sequence}`,
      sender: { uid: "demo-new-paid", name: "热心观众", avatar: null },
      target: null,
      content: "主播，请读一下这条新的上头条消息！",
      payment: { huyaCoin: 1_000 },
      display: {
        level: 2, totalSec: 1_800, remainingSec: 1_800,
        expireAt: new Date(Date.now() + 20 * 60_000).toISOString(),
      },
      priority: "critical",
    };
    dispatch({ type: "paid_snapshot", items: [...state.paidMessages, item], receivedAt: Date.now() });
    setActiveDrawer(null);
  }

  function resetDemo() {
    try { window.localStorage.removeItem(STUDIO_DEMO_VISIBILITY_STORAGE_KEY); }
    catch { /* Reload still restores the sample messages. */ }
    window.location.reload();
  }

  async function toggleWakeLock() {
    if (wakeWantedRef.current) {
      wakeWantedRef.current = false;
      await wakeLockRef.current?.release();
      wakeLockRef.current = null;
      setWakeStatus((current) => current === "unsupported" ? current : "off");
      return;
    }
    wakeWantedRef.current = true;
    await requestWakeLock();
  }

  async function toggleFullscreen() {
    if (!fullscreenSupported || !rootRef.current) return;
    try {
      if (document.fullscreenElement === rootRef.current) await document.exitFullscreen();
      else await rootRef.current.requestFullscreen();
    } catch {}
  }

  return <div className="studio-v2" ref={rootRef}>
    <header className="studio-topbar">
      <div className={`studio-connection is-${state.connection}${desktopPaused ? " is-paused" : ""}`} role="status">
        <span aria-hidden="true" />
        <div>
          <strong className="studio-status-mobile">{connectionLabels[state.connection]}</strong>
          <strong className="studio-status-desktop">{desktopPaused ? "暂停" : connectionLabels[state.connection]}</strong>
          <small>{relativeTime(state.lastBusinessEventAt, now)}</small>
        </div>
      </div>
      <div className="studio-visibility-controls" aria-label="消息显示设置">
        <button type="button" className={visibility.paid ? "is-on" : "is-off"} aria-pressed={visibility.paid} aria-label={`上头条：${visibility.paid ? "显示" : "隐藏"}`} onClick={() => toggleVisibility("paid")} title={visibility.paid ? "隐藏上头条" : "显示上头条"}>
          {visibility.paid ? <Eye size={16} aria-hidden="true" /> : <EyeOff size={16} aria-hidden="true" />}<span>头条</span>
        </button>
        <button type="button" className={visibility.gift ? "is-on" : "is-off"} aria-pressed={visibility.gift} aria-label={`礼物：${visibility.gift ? "显示" : "隐藏"}`} onClick={() => toggleVisibility("gift")} title={visibility.gift ? "隐藏礼物" : "显示礼物"}>
          {visibility.gift ? <Eye size={16} aria-hidden="true" /> : <EyeOff size={16} aria-hidden="true" />}<span>礼物</span>
        </button>
      </div>
      <div className="studio-controls">
        <button type="button" className={state.paused ? "is-active" : ""} onClick={() => dispatch({ type: "pause", value: !state.paused })} aria-label={state.paused ? "恢复实时展示" : "暂停实时展示"} title={state.paused ? "恢复展示" : "暂停展示"}>
          {state.paused ? <Play size={20} /> : <Pause size={20} />}
        </button>
        <button type="button" className={wakeStatus === "on" ? "is-active" : wakeStatus === "denied" ? "is-error" : ""} onClick={() => void toggleWakeLock()} disabled={wakeStatus === "unsupported"} aria-label={`屏幕常亮：${wakeStatus === "on" ? "已开启" : wakeStatus === "unsupported" ? "不支持" : wakeStatus === "denied" ? "申请失败" : "未开启"}`} title="保持屏幕常亮">
          <Sun size={20} /><span>{wakeStatus === "on" ? "开" : wakeStatus === "unsupported" ? "×" : wakeStatus === "denied" ? "!" : ""}</span>
        </button>
        {fullscreenSupported ? <button type="button" className={isFullscreen ? "is-active" : ""} onClick={() => void toggleFullscreen()} aria-label={isFullscreen ? "退出全屏" : "进入全屏"} title={isFullscreen ? "退出全屏" : "全屏"}><Maximize2 size={20} /></button> : null}
        <button type="button" className={activeDrawer === "details" ? "is-active" : ""} onClick={() => setActiveDrawer("details")} aria-label="打开工作台详情" title="详情"><MoreHorizontal size={22} /></button>
      </div>
    </header>

    {statusDescription ? <div className={`studio-status-banner is-${state.connection}`}><span>{statusDescription}</span><button type="button" onClick={manualRetry}><RefreshCw size={16} />手动重试</button></div> : null}
    {wakeStatus === "denied" ? <p className="studio-capability-alert">屏幕常亮申请失败，请检查浏览器权限。</p> : null}
    {wakeStatus === "unsupported" ? <p className="studio-capability-alert">当前浏览器不支持屏幕常亮。</p> : null}

    <div className={`studio-workspace-layout${!visibility.paid && !visibility.gift ? " is-feed-only" : ""}`}>
    {((visibility.paid && (isDesktop || visiblePaid.length > 0)) || (visibility.gift && (isDesktop || visibleGifts.length > 0))) ? <section className="studio-priority-area" aria-label="优先事件">
      {(visibility.paid && (isDesktop || visiblePaid.length > 0)) ? <section className="studio-priority-group is-paid" aria-label="上头条">
        {isDesktop ? <h2 className="studio-priority-heading">上头条</h2> : null}
        {visiblePaid.map((item) => <PaidCard
          key={item.sourceMessageId}
          item={item}
          now={now}
          compact
          onAcknowledge={() => dispatch({ type: "acknowledge_paid", sourceMessageId: item.sourceMessageId })}
        />)}
        {state.paidMessages.length > paidLimit ? <button type="button" className="studio-more-priority" onClick={() => setActiveDrawer("paid")}>还有 {state.paidMessages.length - paidLimit} 条上头条 <ChevronRight size={15} aria-hidden="true" /></button> : null}
      </section> : null}
      {(visibility.gift && (isDesktop || visibleGifts.length > 0)) ? <section className="studio-priority-group is-gift" aria-label="大额礼物">
        {isDesktop ? <h2 className="studio-priority-heading">大额礼物</h2> : null}
        {visibleGifts.map(({ event }) => <GiftCard key={event.id} event={event} dense />)}
        {state.priorityGifts.length > giftLimit ? <button type="button" className="studio-more-priority" onClick={() => setActiveDrawer("gift")}>还有 {state.priorityGifts.length - giftLimit} 个大额礼物 <ChevronRight size={15} aria-hidden="true" /></button> : null}
      </section> : null}
    </section> : null}

    <main className="studio-feed" aria-label="实时消息">
      <div className="studio-atmosphere">
        {isDesktop ? <h2 className="studio-atmosphere-heading">实时弹幕</h2> : null}
      </div>
      {filteredFeed.length ? filteredFeed.map((item) => <FeedRow key={`${item.eventType}-${item.id}`} item={item} now={now} />) : <div className="studio-empty">
        <MessageCircle size={28} aria-hidden="true" />
        <strong>{query ? "没有匹配的消息" : "等待实时消息"}</strong>
        <span>{state.connection === "open" ? "连接正常，直播间暂时安静" : "正在建立实时连接"}</span>
      </div>}
    </main>
    </div>

    {(state.paused || visiblePendingCount > 0) ? <button type="button" className="studio-pending-button" onClick={mergePending}>
      {state.paused ? "已暂停" : state.readingLocked ? "正在查看历史" : "有新事件"} · {visiblePendingCount} 条新事件 <span>↑</span>
    </button> : null}

    {visibility.gift && state.readingLocked && latestGift ? <div className="studio-gift-toast"><GiftCard event={latestGift} compact /></div> : null}

    {activeDrawer ? <div className="studio-drawer-layer">
      <button className="studio-drawer-backdrop" type="button" aria-label="关闭抽屉" onClick={() => setActiveDrawer(null)} />
      <aside className="studio-drawer" role="dialog" aria-modal="true" aria-label={activeDrawer === "paid" ? "全部上头条" : activeDrawer === "gift" ? "全部大额礼物" : "工作台详情"}>
        <header><strong>{activeDrawer === "paid" ? "全部上头条" : activeDrawer === "gift" ? "全部大额礼物" : "工作台详情"}</strong><button ref={drawerCloseRef} type="button" onClick={() => setActiveDrawer(null)} aria-label="关闭抽屉"><X size={20} /></button></header>
        <div className="studio-drawer-body">
        {activeDrawer === "paid" ? <div className="studio-drawer-list">
          {state.paidMessages.length ? state.paidMessages.map((item) => <PaidCard
            key={item.sourceMessageId}
            item={item}
            now={now}
            onAcknowledge={() => dispatch({ type: "acknowledge_paid", sourceMessageId: item.sourceMessageId })}
          />) : <p className="studio-drawer-empty">当前没有上头条</p>}
        </div> : null}
        {activeDrawer === "gift" ? <div className="studio-drawer-list">
          {state.priorityGifts.length ? state.priorityGifts.map(({ event }) => <GiftCard key={event.id} event={event} />) : <p className="studio-drawer-empty">当前没有大额礼物</p>}
        </div> : null}
        {activeDrawer === "details" ? <>
          <label className="studio-detail-search"><Search size={18} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索当前消息" /></label>
          <dl>
            <div><dt>房间号</dt><dd>{state.bootstrap?.room.roomId ?? "—"}</dd></div>
            <div><dt>当前场次</dt><dd>{state.bootstrap?.session?.status === "active" ? "进行中" : state.bootstrap?.session ? "已结束" : "—"}</dd></div>
            <div><dt>本场弹幕</dt><dd>{state.bootstrap?.messageCount?.toLocaleString("zh-CN") ?? "—"}</dd></div>
            <div><dt>实时连接</dt><dd>{connectionLabels[state.connection]}</dd></div>
            <div><dt>采集器</dt><dd>{state.bootstrap?.room.collectorStatus ?? "—"}</dd></div>
            <div><dt>最近事件</dt><dd>{relativeTime(state.lastBusinessEventAt, now)}</dd></div>
          </dl>
          {state.bootstrapError ? <p>{state.bootstrapError}</p> : null}
          {demoSeed ? <div className="studio-demo-actions" aria-label="演示控制">
            <strong>演示控制</strong>
            <button type="button" onClick={addDemoChat}>添加弹幕</button>
            <button type="button" onClick={addDemoGift}>添加礼物</button>
            <button type="button" onClick={addDemoPaid}>添加上头条</button>
            <button type="button" onClick={resetDemo}>重置演示</button>
          </div> : <button type="button" className="studio-detail-action" onClick={() => void loadBootstrap()}><RefreshCw size={17} />刷新详情</button>}
        </> : null}
        </div>
      </aside>
    </div> : null}

    {debugEnabled ? <aside className="studio-debug" aria-label="SSE 调试信息"><strong>SSE DEBUG</strong>{debugLines.map((line, index) => <code key={`${line}-${index}`}>{line}</code>)}</aside> : null}
  </div>;
}
