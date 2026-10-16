import type { CompanionRepository } from "./repository";
import type { companionUserStats } from "./server";
import type { DanmuRealtimeTopMessagesResponse } from "@/lib/danmu/types";
import { COMPANION_HEARTBEAT_INTERVAL_SECONDS, COMPANION_MAX_GAP_SECONDS, type CompanionBroadcast, type CompanionLiveStatus, type CompanionStats } from "./config";

export type CompanionProfile = Awaited<ReturnType<typeof companionUserStats>>;
type SessionReply = Awaited<ReturnType<CompanionRepository["createSession"]>>;
type HeartbeatReply = Awaited<ReturnType<CompanionRepository["heartbeat"]>>;
type Fetcher = typeof fetch;
const BASE = "/api/v1/companion";
const RETRY_MS = 5_000;
export const REALTIME_TOP_POLL_MS = 2_000;

class RequestError extends Error {
  constructor(public status: number, public code?: string, public ackSeq?: number, public retryMs = RETRY_MS) { super(code || "request failed"); }
}

async function json<T>(fetcher: Fetcher, path: string, body?: object): Promise<T> {
  const response = await fetcher(path, {
    method: body ? "POST" : "GET", cache: "no-store", credentials: "same-origin",
    ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(10_000),
  });
  const payload = await response.json();
  if (!response.ok) {
    const retry = Number(response.headers.get("Retry-After"));
    throw new RequestError(response.status, payload.code, payload.ackSeq,
      Number.isFinite(retry) && retry > 0 ? Math.min(retry * 1000, 60_000) : RETRY_MS);
  }
  return payload as T;
}
const validSeq = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value < Number.MAX_SAFE_INTEGER;
function validateSnapshot(value: SessionReply | HeartbeatReply) {
  if (!value.sessionId || !validSeq(value.ackSeq) || !["live", "offline", "unknown"].includes(value.liveStatus)
    || !value.stats || !Object.values(value.stats).every((counter) => Number.isSafeInteger(counter) && counter >= 0)) {
    throw new RequestError(409, "COMPANION_PROTOCOL_ERROR");
  }
  if (value.broadcast != null && (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value.broadcast.id)
    || !Number.isSafeInteger(value.broadcast.companionSeconds) || value.broadcast.companionSeconds < 0)) {
    throw new RequestError(409, "COMPANION_PROTOCOL_ERROR");
  }
}

export type CompanionView = {
  loading: boolean;
  user: CompanionProfile["user"];
  stats: CompanionStats | null;
  broadcast: CompanionBroadcast | null;
  sessionId: string | null;
  liveStatus: CompanionLiveStatus;
  companionActive: boolean;
  confirmedAt: number | null;
  pausedAt: number | null;
  message: string;
  needsRecovery: boolean;
  earnedPoints: number;
};
export const INITIAL_COMPANION_VIEW: CompanionView = {
  loading: true, user: null, stats: null, broadcast: null, sessionId: null, liveStatus: "unknown", companionActive: false,
  confirmedAt: null, pausedAt: null, message: "", needsRecovery: false, earnedPoints: 0,
};

/** Browser presence protocol only. It never sends time, points, or live decisions. */
export class CompanionBrowserClient {
  private view = INITIAL_COMPANION_VIEW;
  private listeners = new Set<() => void>();
  private mounts = 0;
  private running = false;
  private generation = 0;
  private creationKey: string | null = null;
  private nextSeq = 1;
  private inFlight = false;
  private profilePending = false;
  private cadence: ReturnType<typeof setInterval> | undefined;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private pointsTimer: ReturnType<typeof setTimeout> | undefined;
  private balanceRevision = 0;
  private retryNotBefore = 0;

  constructor(private readonly fetcher: Fetcher = fetch, private readonly now = Date.now,
    private readonly newKey = () => crypto.randomUUID()) {}
  getSnapshot = () => this.view;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private patch(value: Partial<CompanionView>) { this.view = { ...this.view, ...value }; this.listeners.forEach((listener) => listener()); }
  // Authoritative store response; protect it from an older in-flight heartbeat.
  acceptStoreBalance = (points: number) => {
    if (!Number.isSafeInteger(points) || points < 0 || !this.view.stats) return;
    this.balanceRevision++;
    this.patch({ stats: { ...this.view.stats, availablePoints: points } });
    this.recover();
  };

  /** Read-only wallet refresh after an interaction; never creates a billing tick. */
  refreshPoints = async () => {
    const generation = this.generation;
    const revision = ++this.balanceRevision;
    try {
      const profile = await json<CompanionProfile>(this.fetcher, `${BASE}/stats`);
      if (this.running && generation === this.generation && revision === this.balanceRevision
        && profile.user?.id === this.view.user?.id && profile.stats) {
        this.patch({ stats: this.view.stats ? { ...this.view.stats, availablePoints: profile.stats.availablePoints,
          lifetimeEarnedPoints: Math.max(this.view.stats.lifetimeEarnedPoints, profile.stats.lifetimeEarnedPoints) } : profile.stats });
      }
    } catch { /* Normal heartbeat/focus will retry the authoritative balance. */ }
  };

  mount() {
    this.mounts++;
    if (this.running) return;
    this.running = true;
    void this.refreshIdentity();
  }
  unmount() {
    this.mounts--;
    // React's effect replay reattaches synchronously; don't end its shared session.
    queueMicrotask(() => { if (this.mounts === 0) this.stop(); });
  }
  private clearTimers() { clearInterval(this.cadence); clearTimeout(this.retry); clearTimeout(this.pointsTimer); }
  private end(id: string) {
    void this.fetcher(`${BASE}/sessions/${encodeURIComponent(id)}/end`, {
      method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
      body: "{}", keepalive: true,
    }).catch(() => {});
  }
  stop() {
    if (!this.running) return;
    this.running = false;
    this.generation++;
    this.clearTimers();
    if (this.view.sessionId) this.end(this.view.sessionId);
  }
  private loggedOut() {
    this.generation++;
    this.clearTimers();
    if (this.view.sessionId) this.end(this.view.sessionId);
    this.creationKey = null;
    this.patch({ ...INITIAL_COMPANION_VIEW, loading: false });
  }
  private scheduleRetry(delay = RETRY_MS) {
    clearTimeout(this.retry);
    this.retryNotBefore = this.now() + delay;
    this.retry = setTimeout(() => { void (this.view.sessionId ? this.heartbeat() : this.createSession()); }, delay);
  }

  async refreshIdentity() {
    if (!this.running || this.profilePending) return;
    this.profilePending = true;
    const generation = this.generation;
    try {
      const profile = await json<CompanionProfile>(this.fetcher, `${BASE}/stats`);
      if (!this.running || generation !== this.generation) return;
      if (!profile.user) { this.loggedOut(); return; }
      if (this.view.user && profile.user.id !== this.view.user.id) this.loggedOut();
      this.patch({ user: profile.user, ...(this.view.sessionId ? {} : { stats: profile.stats, broadcast: profile.broadcast ?? null }), loading: false });
      if (!this.view.sessionId) await this.createSession();
    } catch {
      if (this.running && generation === this.generation) this.patch({ loading: false, message: "暂时无法读取陪伴信息，请重试。" });
    } finally { this.profilePending = false; }
  }

  private accept(value: SessionReply | HeartbeatReply, balanceRevision: number) {
    this.retryNotBefore = 0;
    const stats = balanceRevision === this.balanceRevision || !this.view.stats ? value.stats : {
      ...value.stats, availablePoints: this.view.stats.availablePoints,
      lifetimeEarnedPoints: Math.max(value.stats.lifetimeEarnedPoints, this.view.stats.lifetimeEarnedPoints),
    };
    this.patch({ sessionId: value.sessionId, stats, broadcast: value.broadcast ?? null, liveStatus: value.liveStatus,
      companionActive: value.companionActive, confirmedAt: this.now(), pausedAt: null, message: "", needsRecovery: false });
  }
  async createSession() {
    if (!this.running || !this.view.user || this.inFlight || this.view.sessionId) return;
    this.inFlight = true;
    const generation = this.generation;
    const balanceRevision = this.balanceRevision;
    try {
      this.creationKey ??= this.newKey();
      const result = await json<SessionReply>(this.fetcher, `${BASE}/sessions`, { creationKey: this.creationKey });
      validateSnapshot(result);
      if (!this.running || generation !== this.generation) { if (!this.running) this.end(result.sessionId); return; }
      if (result.endedAt) throw new RequestError(409, "COMPANION_SESSION_ENDED");
      this.nextSeq = result.ackSeq + 1;
      this.accept(result, balanceRevision);
      clearTimeout(this.retry);
      clearInterval(this.cadence);
      this.cadence = setInterval(() => { void this.heartbeat(); }, COMPANION_HEARTBEAT_INTERVAL_SECONDS * 1000);
    } catch (error) {
      if (this.running && generation === this.generation) this.handleFailure(error);
    } finally { this.inFlight = false; }
  }

  async heartbeat() {
    if (!this.running || !this.view.sessionId || this.inFlight || this.view.needsRecovery || this.now() < this.retryNotBefore) return;
    clearTimeout(this.retry);
    this.inFlight = true;
    const generation = this.generation;
    const balanceRevision = this.balanceRevision;
    const id = this.view.sessionId;
    const seq = this.nextSeq;
    try {
      const result = await json<HeartbeatReply>(this.fetcher, `${BASE}/sessions/${encodeURIComponent(id)}/heartbeat`, { seq });
      validateSnapshot(result);
      if (!this.running || generation !== this.generation) return;
      if (result.sessionId !== id || result.ackSeq !== seq) throw new RequestError(409, "COMPANION_PROTOCOL_ERROR");
      this.nextSeq = result.ackSeq + 1;
      this.accept(result, balanceRevision);
      if (result.earnedPoints > 0) {
        this.patch({ earnedPoints: result.earnedPoints });
        clearTimeout(this.pointsTimer);
        this.pointsTimer = setTimeout(() => this.patch({ earnedPoints: 0 }), 1800);
      }
    } catch (error) {
      if (this.running && generation === this.generation) this.handleFailure(error);
    } finally { this.inFlight = false; }
  }
  private handleFailure(error: unknown) {
    if (error instanceof RequestError && error.status === 401) { this.loggedOut(); return; }
    this.patch({ pausedAt: this.view.pausedAt ?? this.now(), message: "连接中…陪伴记录将在恢复后同步。" });
    if (error instanceof RequestError && error.status === 409) {
      if (error.code === "COMPANION_SEQ_CONFLICT" && validSeq(error.ackSeq)) {
        this.nextSeq = error.ackSeq + 1;
        this.scheduleRetry();
        return;
      }
      this.patch({ needsRecovery: true, message: "陪伴连接需要重新同步，请重新连接。" });
      clearInterval(this.cadence);
      return;
    }
    if (error instanceof RequestError && error.status >= 400 && error.status < 500 && error.status !== 429) {
      this.patch({ needsRecovery: true, message: "暂时无法连接陪伴记录，请重试。" });
      clearInterval(this.cadence);
      return;
    }
    this.scheduleRetry(error instanceof RequestError ? error.retryMs : RETRY_MS);
  }
  recover = () => {
    if (this.inFlight) return;
    if (!this.view.user) { void this.refreshIdentity(); return; }
    if (this.view.needsRecovery) {
      this.generation++;
      this.clearTimers();
      if (this.view.sessionId) this.end(this.view.sessionId);
      this.creationKey = null; // A deliberate new session, never a create-request retry.
      this.nextSeq = 1;
      this.patch({ sessionId: null, confirmedAt: null, pausedAt: null, needsRecovery: false, companionActive: false });
    }
    void (this.view.sessionId ? this.heartbeat() : this.createSession());
  };
  disconnected = () => {
    if (this.view.sessionId) this.patch({ pausedAt: this.view.pausedAt ?? this.now(), message: "连接中…陪伴记录将在恢复后同步。" });
  };
}

export const INITIAL_TOP_VIEW = { data: null as DanmuRealtimeTopMessagesResponse | null, loading: true, interrupted: false };
export class CompanionTopClient {
  private view = INITIAL_TOP_VIEW;
  private listeners = new Set<() => void>();
  private timer: ReturnType<typeof setInterval> | undefined;
  private running = false;
  private mounts = 0;
  private inFlight = false;
  constructor(private readonly fetcher: Fetcher = fetch, private readonly visible = () => document.visibilityState !== "hidden") {}
  getSnapshot = () => this.view;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  mount() { this.mounts++; if (this.running) return; this.running = true; void this.refresh(); this.timer = setInterval(() => { void this.refresh(); }, REALTIME_TOP_POLL_MS); }
  unmount() { this.mounts--; queueMicrotask(() => { if (!this.mounts) { this.running = false; clearInterval(this.timer); } }); }
  refresh = async () => {
    if (!this.running || this.inFlight || !this.visible()) return;
    this.inFlight = true;
    try {
      const data = await json<DanmuRealtimeTopMessagesResponse>(this.fetcher, "/api/v1/danmu/realtime-top-messages");
      if (!Array.isArray(data.windows)) throw new Error("invalid ranking");
      if (this.running) this.view = { data, loading: false, interrupted: false };
    } catch { if (this.running) this.view = { ...this.view, loading: false, interrupted: true }; }
    finally { this.inFlight = false; if (this.running) this.listeners.forEach((listener) => listener()); }
  };
}

export function displayedBroadcastSeconds(view: CompanionView, now: number) {
  const base = view.broadcast?.companionSeconds ?? 0;
  if (!view.broadcast || !view.sessionId || view.liveStatus !== "live" || !view.companionActive || view.confirmedAt === null) return base;
  const until = Math.min(view.pausedAt ?? now, view.confirmedAt + COMPANION_MAX_GAP_SECONDS * 1000);
  const elapsed = Math.max(0, Math.floor((until - view.confirmedAt) / 1000));
  return base + elapsed;
}
export const formatTodayDuration = (seconds: number) => [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map((value) => String(value).padStart(2, "0")).join(":");
export const formatTotalDuration = (seconds: number) => `${Math.floor(seconds / 3600)}小时 ${Math.floor(seconds / 60) % 60}分`;
