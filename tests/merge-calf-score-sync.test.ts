import { afterEach, describe, expect, it, vi } from "vitest";
import { ScoreOutbox, type ScoreStorage } from "@/lib/merge-calf/browser/score-outbox";
import { ScoreSync, type ScoreSyncState } from "@/lib/merge-calf/browser/score-sync";
import { fetchMergeCalfLeaderboard, SCORE_REQUEST_TIMEOUT_MS, submitMergeCalfRun } from "@/lib/merge-calf/browser/leaderboard";
import { scoreRun } from "./merge-calf-score-fixtures";

function storage(): ScoreStorage {
  const values = new Map<string, string>();
  return { get length() { return values.size; }, key: (index) => [...values.keys()][index] ?? null,
    getItem: (key) => values.get(key) ?? null, setItem: (key, value) => { values.set(key, value); }, removeItem: (key) => { values.delete(key); } };
}
const board = (accountId: string | null = "one") => ({ enabled: true, signedIn: Boolean(accountId), accountId, entries: [], viewer: null, total: 0 });
const active: ScoreSync[] = [];
function fixture(store = storage()) {
  const outbox = new ScoreOutbox(store);
  const load = vi.fn().mockResolvedValue(board());
  const send = vi.fn().mockResolvedValue({ saved: true, status: 200, rank: 1, improved: true });
  const states: ScoreSyncState[] = [];
  const sync = new ScoreSync(outbox, (state) => states.push(state), { load, send });
  active.push(sync);
  return { outbox, sync, load, send, states, store };
}
afterEach(() => { active.splice(0).forEach((sync) => sync.dispose()); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("成绩补传", () => {
  it("同seed的两局独立保存，刷新后恢复，重复入队只计一份", () => {
    const store = storage(), outbox = new ScoreOutbox(store);
    const one = scoreRun(), two = scoreRun({ seed: one.seed });
    outbox.add(one, "one"); outbox.add(two, "one"); outbox.add(one, "one");
    expect(new ScoreOutbox(store).all().map((item) => item.run.runId)).toEqual([one.runId, two.runId]);
  });
  it("网络断开保留队列，刷新后成功补传再删除", async () => {
    const first = fixture();
    first.outbox.add(scoreRun(), "one"); first.send.mockResolvedValue({ status: 0, saved: false, error: "网络中断" });
    await first.sync.sync();
    expect(first.outbox.all()).toHaveLength(1);
    expect(first.states.at(-1)?.submit).toMatchObject({ status: "error", retryable: true });
    first.sync.dispose();
    const second = fixture(first.store);
    await second.sync.sync(true);
    expect(second.send).toHaveBeenCalledOnce(); expect(new ScoreOutbox(first.store).all()).toHaveLength(0);
  });
  it("游客只有主动登录保存后，才将待传成绩绑定到登录账号", async () => {
    const { outbox, sync, send, load } = fixture();
    outbox.add(scoreRun(), null); load.mockResolvedValue(board(null));
    await sync.sync(); expect(send).not.toHaveBeenCalled();
    load.mockResolvedValue(board("one")); await sync.sync(); expect(send).not.toHaveBeenCalled();
    outbox.authorizeGuests(); await sync.sync();
    expect(send).toHaveBeenCalledWith(expect.anything(), "one", expect.any(AbortSignal));
    expect(outbox.all()).toHaveLength(0);
  });
  it("换账号不冒领旧成绩，会话在请求中变化也不丢失原账号记录", async () => {
    const { outbox, sync, send, load } = fixture();
    outbox.add(scoreRun(), "one"); load.mockResolvedValue(board("two"));
    await sync.sync(); expect(send).not.toHaveBeenCalled();
    load.mockResolvedValue(board("one")); send.mockResolvedValue({ saved: false, status: 409, field: "account" });
    await sync.sync(); expect(outbox.all()[0].ownerId).toBe("one");
    expect(outbox.all()[0].rejected).toBeUndefined();
  });
  it("429遵守Retry-After，即使手动点击也不会立即重发", async () => {
    vi.useFakeTimers();
    const { outbox, sync, send } = fixture(); outbox.add(scoreRun(), "one");
    send.mockResolvedValueOnce({ status: 429, saved: false, retryAfterMs: 60_000, error: "稍后再试" });
    await sync.sync(); await sync.sync(true); expect(send).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(send).toHaveBeenCalledTimes(2); expect(outbox.all()).toHaveLength(0);
  });
  it("422记录具体原因，刷新和手动补传都不会无限提交", async () => {
    const { outbox, sync, send, store } = fixture(); outbox.add(scoreRun(), "one");
    send.mockResolvedValue({ status: 422, saved: false, error: "规则版本已更新" });
    await sync.sync(); await sync.sync(true); expect(send).toHaveBeenCalledTimes(1);
    expect(new ScoreOutbox(store).all()[0].rejected).toBe("规则版本已更新");
  });
  it("永久拒绝记录单独列出，移除后刷新不再出现且不再补传", async () => {
    const { outbox, sync, send, states, store } = fixture();
    const run = scoreRun(); outbox.add(run, "one");
    send.mockResolvedValue({ status: 422, saved: false, error: "规则版本已更新" });
    await sync.sync();
    expect(states.at(-1)).toMatchObject({ pending: 0, records: [{ id: run.runId, state: "rejected", reason: "规则版本已更新", removable: true }] });
    const boardBefore = states.at(-1)?.board;
    sync.discard(run.runId);
    expect(new ScoreOutbox(store).all()).toHaveLength(0);
    expect(states.at(-1)).toMatchObject({ pending: 0, records: [], submit: { status: "idle" }, board: boardBefore });
    await sync.sync(true); expect(send).toHaveBeenCalledTimes(1);
  });
  it("移除旧账号记录只清理选中条目，保留本账号和游客待传成绩", async () => {
    const { outbox, sync, send, states, store } = fixture();
    const old = scoreRun(), own = scoreRun(), guest = scoreRun();
    outbox.add(old, "other"); outbox.add(own, "one"); outbox.add(guest, null);
    send.mockResolvedValue({ status: 0, saved: false });
    await sync.sync();
    expect(states.at(-1)?.records.find((item) => item.id === old.runId)).toMatchObject({ state: "other-account", removable: true });
    expect(states.at(-1)?.pending).toBe(2);
    sync.discard(old.runId);
    expect(new ScoreOutbox(store).all().map((item) => item.run.runId)).toEqual([own.runId, guest.runId]);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0].runId).toBe(own.runId);
  });
  it("存储拒绝删除时保留记录并显示失败原因，可再次移除", async () => {
    const { outbox, sync, states, store } = fixture();
    const run = scoreRun(); outbox.add(run, "other"); await sync.sync();
    const original = store.removeItem;
    store.removeItem = () => { throw new Error("blocked"); };
    sync.discard(run.runId);
    expect(outbox.all()).toHaveLength(1);
    expect(new ScoreOutbox(store).all()).toHaveLength(1);
    expect(states.at(-1)?.recordError).toContain("未能移除");
    store.removeItem = original; sync.discard(run.runId);
    expect(states.at(-1)).toMatchObject({ records: [], recordError: "" });
  });
  it("正在上传以及正常等待上传的记录不能被清理", async () => {
    const { outbox, sync, send, states } = fixture();
    const run = scoreRun(); outbox.add(run, "one");
    let finish!: (value: { status: number; saved: boolean }) => void;
    send.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const task = sync.sync();
    await vi.waitFor(() => expect(send).toHaveBeenCalledOnce());
    expect(states.at(-1)?.records[0]).toMatchObject({ state: "sending", removable: false });
    sync.discard(run.runId); expect(outbox.all()).toHaveLength(1);
    expect(states.at(-1)?.recordError).toContain("暂不能移除");
    finish({ status: 0, saved: false }); await task;
    sync.discard(run.runId); expect(outbox.all()).toHaveLength(1);
    expect(states.at(-1)?.records[0]).toMatchObject({ state: "pending", removable: false });
  });
  it("失败记录不影响下一局保存，重开只清理显示状态", async () => {
    const { outbox, sync, send } = fixture();
    const one = scoreRun(), two = scoreRun(); outbox.add(one, "one");
    send.mockResolvedValueOnce({ status: 503, saved: false }); await sync.sync();
    sync.resetDisplay(); outbox.add(two, "one"); await sync.sync(true);
    expect(send.mock.calls.map((call) => call[0].runId)).toEqual([one.runId, one.runId, two.runId]);
    expect(outbox.all()).toHaveLength(0);
  });
  it("存储不可用会保留内存副本并明确告知，退出后不继续回调", async () => {
    const store = storage(); store.setItem = () => { throw new Error("quota"); };
    const { outbox, sync, load, states } = fixture(store); outbox.add(scoreRun(), "one");
    expect(outbox.warning).toContain("保持本页打开");
    let resolve!: (value: ReturnType<typeof board>) => void;
    load.mockImplementation(() => new Promise((done) => { resolve = done; }));
    const pending = sync.sync(); const count = states.length;
    sync.dispose(); resolve(board()); await pending;
    expect(states).toHaveLength(count); expect(outbox.all()).toHaveLength(1);
  });
  it("503显示故障而不是排行榜未开放，保留最近一次榜单", async () => {
    const { sync, states, load } = fixture(); await sync.sync();
    load.mockResolvedValue({ ...board(null), enabled: false, error: "服务不可用" }); await sync.sync();
    expect(states.at(-1)).toMatchObject({ board: { enabled: true, accountId: "one" }, boardError: "服务不可用" });
  });
});

describe("成绩网络请求", () => {
  it("请求超时主动中止且保留可重试语义", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn((_url, init: RequestInit) => new Promise((_resolve, reject) => {
      init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
    })));
    const result = submitMergeCalfRun(scoreRun(), "one");
    await vi.advanceTimersByTimeAsync(SCORE_REQUEST_TIMEOUT_MS);
    expect(await result).toMatchObject({ saved: false, status: 0, error: expect.stringContaining("超时") });
  });
  it("503不能伪装成未开放，200空响应也不能伪装成上传成功", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json({ enabled: false, error: "数据库不可用" }, { status: 503 }))
      .mockResolvedValueOnce(Response.json({})));
    expect(await fetchMergeCalfLeaderboard()).toMatchObject({ error: "数据库不可用" });
    expect(await submitMergeCalfRun(scoreRun(), "one")).toMatchObject({ saved: false });
  });
});
