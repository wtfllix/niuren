import type { MergeCalfRun } from "../core/score";
import type { MergeCalfLeaderboardResponse, MergeCalfSubmitResponse } from "../leaderboard-types";
import { fetchMergeCalfLeaderboard, submitMergeCalfRun } from "./leaderboard";
import { ScoreOutbox } from "./score-outbox";

export type ScoreSubmitState =
  | { status: "idle" }
  | { status: "sending" }
  | { status: "guest" }
  | { status: "error"; error: string; retryable: boolean }
  | { status: "done"; rank?: number; total?: number; improved?: boolean; bestScore?: number };
export type ScoreRecord = {
  id: string; score: number; createdAt: number;
  state: "pending" | "guest" | "sending" | "rejected" | "other-account";
  reason: string; removable: boolean;
};
export type ScoreSyncState = {
  board: MergeCalfLeaderboardResponse | null; loading: boolean; boardError: string;
  submit: ScoreSubmitState; pending: number; storageWarning: string;
  records: ScoreRecord[]; recordError: string;
};
export const INITIAL_SCORE_SYNC: ScoreSyncState = { board: null, loading: true, boardError: "", submit: { status: "idle" }, pending: 0, storageWarning: "", records: [], recordError: "" };

type Dependencies = {
  load: typeof fetchMergeCalfLeaderboard;
  send: typeof submitMergeCalfRun;
};

/** The durable queue owns uploads independently from the currently displayed game. */
export class ScoreSync {
  private state: ScoreSyncState = { ...INITIAL_SCORE_SYNC };
  private controller = new AbortController();
  private busy = false;
  private requested = false;
  private forceRequested = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private inFlightId: string | null = null;
  constructor(readonly outbox: ScoreOutbox, private readonly notify: (state: ScoreSyncState) => void,
    private readonly network: Dependencies = { load: fetchMergeCalfLeaderboard, send: submitMergeCalfRun }) {}
  private emit(patch: Partial<ScoreSyncState> = {}) {
    if (this.controller.signal.aborted) return;
    const board = patch.board ?? this.state.board;
    const records = this.outbox.all().map<ScoreRecord>((item) => {
      const sending = item.run.runId === this.inFlightId;
      const otherAccount = board !== null && item.ownerId !== null && item.ownerId !== board.accountId;
      return {
        id: item.run.runId, score: item.run.score, createdAt: item.createdAt,
        state: sending ? "sending" : item.rejected ? "rejected" : otherAccount ? "other-account" : item.ownerId === null ? "guest" : "pending",
        reason: sending ? "正在上传" : item.rejected || (otherAccount ? "请使用原账号登录后补传" : item.ownerId === null ? "登录后可保存" : "等待补传"),
        removable: !sending && (Boolean(item.rejected) || otherAccount),
      };
    });
    this.state = { ...this.state, ...patch, records, pending: records.filter((record) => !["rejected", "other-account"].includes(record.state)).length, storageWarning: this.outbox.warning };
    this.notify(this.state);
  }
  add(run: MergeCalfRun) {
    if (run.score <= 0 || this.controller.signal.aborted) return;
    this.outbox.add(run, this.state.board?.accountId ?? null);
    this.emit(); void this.sync();
  }
  authorizeGuests() { this.outbox.authorizeGuests(); void this.sync(true); }
  reload() {
    this.outbox.reload();
    this.emit(this.outbox.all().length === 0 && this.state.submit.status === "error" ? { submit: { status: "idle" } } : {});
    void this.sync();
  }
  discard(id: string) {
    if (this.controller.signal.aborted) return;
    const item = this.outbox.all().find((entry) => entry.run.runId === id);
    if (!item) { this.emit(); return; }
    const removable = item.rejected || (this.state.board !== null && item.ownerId !== null && item.ownerId !== this.state.board.accountId);
    if (id === this.inFlightId || !removable) {
      this.emit({ recordError: "这局仍在等待上传，暂不能移除。" }); return;
    }
    if (!this.outbox.discard(id)) {
      this.emit({ recordError: "浏览器未能移除这条记录，请重试。" }); return;
    }
    this.emit({ recordError: "", ...(this.state.submit.status === "error" || this.state.submit.status === "guest" ? { submit: { status: "idle" as const } } : {}) });
  }
  resetDisplay() { this.emit({ submit: { status: "idle" } }); }
  async sync(force = false) {
    if (this.controller.signal.aborted) return;
    if (this.busy) { this.requested = true; this.forceRequested ||= force; return; }
    this.busy = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.emit({ loading: true });
    try {
      const board = await this.network.load(this.controller.signal);
      if (this.controller.signal.aborted) return;
      if (!board || board.error) {
        this.emit({ loading: false, boardError: board?.error || "榜单没读出来，请稍后重试。" });
        if (this.outbox.all().length) this.schedule(15_000);
        return;
      }
      this.emit({ board, boardError: "", loading: false });
      if (!board.enabled) return;
      if (!board.signedIn || !board.accountId) {
        if (this.outbox.all().length) this.emit({ submit: { status: "guest" } });
        return;
      }
      const accountId = board.accountId;
      this.outbox.claim(accountId);
      let saved = false;
      for (const item of this.outbox.all()) {
        if (item.ownerId !== accountId) continue;
        if (item.rejected) { this.emit({ submit: { status: "error", error: item.rejected, retryable: false } }); continue; }
        if ((!force || item.rateLimited) && item.nextAttemptAt > Date.now()) { this.schedule(item.nextAttemptAt - Date.now()); continue; }
        this.inFlightId = item.run.runId;
        this.emit({ submit: { status: "sending" } });
        let result: MergeCalfSubmitResponse;
        try { result = await this.network.send(item.run, accountId, this.controller.signal); }
        finally { this.inFlightId = null; }
        if (this.controller.signal.aborted) return;
        if (result.saved === true) {
          this.outbox.remove(item.run.runId); saved = true;
          this.emit({ submit: { ...result, status: "done" } });
        } else {
          this.fail(item, result);
          // Stop on auth, rate or service errors instead of burning through a queue.
          if (result.status === 401 || result.field === "account" || result.status === 429 || !result.status || result.status >= 500) break;
        }
      }
      const remaining = this.outbox.all();
      if (remaining.some((item) => item.ownerId === null)) this.emit({ submit: { status: "guest" } });
      else if (remaining.length && !remaining.some((item) => item.ownerId === accountId)) {
        this.emit({ submit: { status: "error", error: "有成绩属于其他账号，请使用原账号登录后补传。", retryable: false } });
      }
      if (saved) {
        const updated = await this.network.load(this.controller.signal);
        if (updated && !updated.error) this.emit({ board: updated });
      }
    } catch {
      if (!this.controller.signal.aborted) {
        this.emit({ loading: false, boardError: "网络连接失败，请稍后重试。" });
        if (this.outbox.all().length) this.schedule(15_000);
      }
    } finally {
      this.busy = false;
      if (this.requested) {
        const forceNext = this.forceRequested;
        this.requested = false; this.forceRequested = false;
        void this.sync(forceNext);
      }
    }
  }
  private fail(item: ReturnType<ScoreOutbox["all"]>[number], result: MergeCalfSubmitResponse) {
    if (result.status === 401 || result.field === "account") {
      this.emit({ submit: { status: "guest" } }); return;
    }
    const retryable = !result.status || result.status === 429 || result.status >= 500;
    const error = result.error || (result.status === 429 ? "提交频繁，请稍后再试。" : "成绩未获接受，请保留记录并稍后查看。");
    if (retryable) {
      const delay = result.retryAfterMs ?? Math.min(60_000, 3000 * 2 ** Math.min(item.attempts, 5));
      this.outbox.defer(item, delay, result.status === 429); this.schedule(delay);
    } else this.outbox.reject(item, error);
    this.emit({ submit: { status: "error", error, retryable } });
  }
  private schedule(delay: number) {
    if (this.timer || this.controller.signal.aborted) return;
    this.timer = setTimeout(() => { this.timer = null; void this.sync(); }, Math.max(1000, Math.min(3_600_000, delay)));
  }
  dispose() { this.controller.abort(); if (this.timer) clearTimeout(this.timer); this.timer = null; }
}
