import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CompanionBrowserClient, CompanionTopClient, displayedBroadcastSeconds, formatTodayDuration, formatTotalDuration } from "@/lib/companion/browser-client";
import type { CompanionView } from "@/lib/companion/browser-client";

const id = "12345678-1234-4234-8234-123456789012";
const user = { id: "user", publicNumber: 2600100, name: "牛崽", avatarUrl: null, honor: null };
const stats = { todayCompanionSeconds: 60, totalCompanionSeconds: 3600, todayEarnedPoints: 1, lifetimeEarnedPoints: 60, availablePoints: 60 };
const broadcast = { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", companionSeconds: 60 };
const createReply = (status = "live") => ({ sessionId: id, ackSeq: 0, endedAt: null, liveStatus: status, companionActive: status === "live", stats, broadcast });
let client: CompanionBrowserClient;
let fetcher: ReturnType<typeof vi.fn<typeof fetch>>;
let seqs: number[];
let heartbeatReply: (seq: number) => Promise<Response>;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-10T04:00:00Z"));
  seqs = [];
  heartbeatReply = async (seq) => Response.json({ ...createReply(), ackSeq: seq, creditedSeconds: 30, earnedPoints: 0 });
  fetcher = vi.fn<typeof fetch>(async (url, init) => {
    const path = String(url);
    if (path.endsWith("/stats")) return Response.json({ user, stats });
    if (path.endsWith("/heartbeat")) { const seq = JSON.parse(init!.body as string).seq; seqs.push(seq); return heartbeatReply(seq); }
    return Response.json(createReply());
  });
  client = new CompanionBrowserClient(fetcher, Date.now, () => "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
});
afterEach(() => { client.stop(); vi.useRealTimers(); });
async function start() { client.mount(); await vi.advanceTimersByTimeAsync(0); }

describe("companion browser presence protocol", () => {
  it("refreshes interaction income through a read-only request and protects it from an older heartbeat", async () => {
    let resolve!: (response: Response) => void;
    heartbeatReply = () => new Promise(done => { resolve = done; });
    await start();
    await vi.advanceTimersByTimeAsync(30_000);
    fetcher.mockImplementationOnce(async () => Response.json({ user, stats: { ...stats, availablePoints: 80, lifetimeEarnedPoints: 80 } }));
    await client.refreshPoints();
    expect(client.getSnapshot().stats?.availablePoints).toBe(80);
    expect(fetcher.mock.calls.at(-1)?.[1]?.method).toBe("GET");
    expect(seqs).toEqual([1]);
    resolve(Response.json({ ...createReply(), ackSeq: 1, earnedPoints: 0 }));
    await vi.advanceTimersByTimeAsync(0);
    expect(client.getSnapshot().stats).toMatchObject({ availablePoints: 80, lifetimeEarnedPoints: 80 });
  });
  it("applies a purchased balance immediately and ignores the pre-purchase balance in a delayed heartbeat", async () => {
    let resolve!: (response: Response) => void;
    heartbeatReply = () => new Promise((done) => { resolve = done; });
    await start();
    await vi.advanceTimersByTimeAsync(30_000);
    client.acceptStoreBalance(40);
    expect(client.getSnapshot().stats?.availablePoints).toBe(40);
    resolve(Response.json({ ...createReply(), ackSeq: 1, earnedPoints: 0 }));
    await vi.advanceTimersByTimeAsync(0);
    expect(client.getSnapshot().stats?.availablePoints).toBe(40);
    heartbeatReply = async (seq) => Response.json({ ...createReply(), stats: { ...stats, availablePoints: 41 }, ackSeq: seq, earnedPoints: 1 });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(client.getSnapshot().stats?.availablePoints).toBe(41);
  });
  it("guests never create a session", async () => {
    fetcher.mockResolvedValue(Response.json({ user: null, stats: null }));
    await start();
    await vi.advanceTimersByTimeAsync(90_000);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(client.getSnapshot()).toMatchObject({ loading: false, user: null, sessionId: null });
  });
  it("logs in, creates once, and sends only seq at a 30-second cadence", async () => {
    await start();
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual(["/api/v1/companion/stats", "/api/v1/companion/sessions"]);
    await vi.advanceTimersByTimeAsync(29_999);
    expect(seqs).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(seqs).toEqual([1, 2]);
    for (const [url, init] of fetcher.mock.calls.filter(([url]) => String(url).endsWith("/heartbeat"))) {
      expect(url).toBe(`/api/v1/companion/sessions/${id}/heartbeat`);
      expect(Object.keys(JSON.parse(init!.body as string))).toEqual(["seq"]);
    }
  });
  it("reuses creationKey on create failure and during React effect replay", async () => {
    let attempts = 0;
    fetcher.mockImplementation(async (url) => {
      if (String(url).endsWith("/stats")) return Response.json({ user, stats });
      if (++attempts === 1) throw new Error("offline");
      return Response.json(createReply());
    });
    client.mount(); client.unmount(); client.mount();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(5000);
    const creates = fetcher.mock.calls.filter(([url]) => String(url).endsWith("/sessions"));
    expect(creates).toHaveLength(2);
    expect(creates.map(([, init]) => JSON.parse(init!.body as string).creationKey))
      .toEqual(["aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"]);
    expect(fetcher.mock.calls.filter(([url]) => String(url).endsWith("/end"))).toHaveLength(0);
  });
  it("never overlaps heartbeats even if one stays pending across multiple ticks", async () => {
    let resolve!: (response: Response) => void;
    heartbeatReply = () => new Promise((done) => { resolve = done; });
    await start();
    await vi.advanceTimersByTimeAsync(90_000);
    expect(seqs).toEqual([1]);
    resolve(Response.json({ ...createReply(), ackSeq: 1, earnedPoints: 0 }));
    await vi.advanceTimersByTimeAsync(0);
    heartbeatReply = async (seq) => Response.json({ ...createReply(), ackSeq: seq, earnedPoints: 0 });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(seqs).toEqual([1, 2]);
  });
  it("network retries keep seq, then move forward only after ACK", async () => {
    let attempts = 0;
    heartbeatReply = async (seq) => {
      if (++attempts === 1) throw new Error("disconnected");
      return Response.json({ ...createReply(), ackSeq: seq, earnedPoints: 1 });
    };
    await start();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(seqs).toEqual([1]);
    expect(client.getSnapshot().pausedAt).not.toBeNull();
    await vi.advanceTimersByTimeAsync(5000);
    expect(seqs).toEqual([1, 1]);
    expect(client.getSnapshot().earnedPoints).toBe(1);
    await vi.advanceTimersByTimeAsync(1800);
    expect(client.getSnapshot().earnedPoints).toBe(0);
    await vi.advanceTimersByTimeAsync(23_200);
    expect(seqs).toEqual([1, 1, 2]);
  });
  it("resynchronizes a 409 with ackSeq without looping on the rejected seq", async () => {
    heartbeatReply = async () => Response.json({ code: "COMPANION_SEQ_CONFLICT", ackSeq: 4 }, { status: 409 });
    await start();
    await vi.advanceTimersByTimeAsync(30_000);
    heartbeatReply = async (seq) => Response.json({ ...createReply(), ackSeq: seq, earnedPoints: 0 });
    await vi.advanceTimersByTimeAsync(5000);
    expect(seqs).toEqual([1, 5]);
  });
  it("stops severe protocol failures until explicit session recovery", async () => {
    heartbeatReply = async () => Response.json({ code: "COMPANION_SESSION_ENDED" }, { status: 409 });
    await start();
    await vi.advanceTimersByTimeAsync(90_000);
    expect(seqs).toEqual([1]);
    expect(client.getSnapshot().needsRecovery).toBe(true);
    client.recover();
    await vi.advanceTimersByTimeAsync(0);
    expect(fetcher.mock.calls.filter(([url]) => String(url).endsWith("/sessions"))).toHaveLength(2);
  });
  it("honors Retry-After rather than allowing the regular cadence to bypass it", async () => {
    heartbeatReply = async () => Response.json({ code: "COMPANION_RATE_LIMITED" }, { status: 429, headers: { "Retry-After": "60" } });
    await start();
    await vi.advanceTimersByTimeAsync(89_999);
    expect(seqs).toEqual([1]);
    await vi.advanceTimersByTimeAsync(1);
    expect(seqs).toEqual([1, 1]);
  });
  it("401 stops heartbeats and clears personal state", async () => {
    heartbeatReply = async () => Response.json({ code: "COMPANION_AUTH_REQUIRED" }, { status: 401 });
    await start();
    await vi.advanceTimersByTimeAsync(90_000);
    expect(seqs).toEqual([1]);
    expect(client.getSnapshot()).toMatchObject({ user: null, stats: null, sessionId: null });
  });
  it("continues heartbeats for both OFFLINE and UNKNOWN", async () => {
    heartbeatReply = async (seq) => Response.json({ ...createReply(seq === 1 ? "offline" : "unknown"), ackSeq: seq, creditedSeconds: 0, earnedPoints: 0 });
    await start();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(seqs).toEqual([1, 2]);
    expect(client.getSnapshot().liveStatus).toBe("unknown");
  });
  it("ends once using keepalive without depending on the result", async () => {
    await start();
    client.stop(); client.stop();
    const ends = fetcher.mock.calls.filter(([url]) => String(url).endsWith("/end"));
    expect(ends).toHaveLength(1);
    expect(ends[0][1]).toMatchObject({ keepalive: true, body: "{}", method: "POST" });
    await vi.advanceTimersByTimeAsync(90_000);
    expect(seqs).toEqual([]);
  });
  it("replaces the old broadcast clock on a new broadcast ACK", async () => {
    await start();
    heartbeatReply = async seq => Response.json({ ...createReply(), ackSeq: seq, earnedPoints: 0,
      broadcast: { id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", companionSeconds: 0 } });
    await vi.advanceTimersByTimeAsync(30_000);
    const view = client.getSnapshot();
    expect(view.broadcast?.companionSeconds).toBe(0);
    expect(displayedBroadcastSeconds(view, view.confirmedAt!)).toBe(0);
  });
  it("rejects malformed broadcast snapshots before accepting the heartbeat", async () => {
    await start();
    heartbeatReply = async seq => Response.json({ ...createReply(), ackSeq: seq, broadcast: { id: "bad", companionSeconds: -1 } });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(client.getSnapshot()).toMatchObject({ needsRecovery: true, broadcast });
  });
});

describe("local display interpolation", () => {
  async function liveView() { await start(); return client.getSnapshot(); }
  it("grows LIVE locally, caps at 75 seconds, and doesn't mutate server stats", async () => {
    const view = await liveView();
    expect(displayedBroadcastSeconds(view, view.confirmedAt! + 10_000)).toBe(70);
    expect(displayedBroadcastSeconds(view, view.confirmedAt! + 76_000)).toBe(135);
    expect(displayedBroadcastSeconds(view, view.confirmedAt! + 300_000)).toBe(135);
    expect(view.stats!.todayCompanionSeconds).toBe(60);
  });
  it.each(["offline", "unknown"] as const)("never interpolates %s", async (status) => {
    const view = await liveView();
    expect(displayedBroadcastSeconds({ ...view, liveStatus: status }, view.confirmedAt! + 30_000)).toBe(60);
  });
  it("freezes on disconnection and skips unestablished sessions", async () => {
    const view = await liveView();
    expect(displayedBroadcastSeconds({ ...view, pausedAt: view.confirmedAt! + 10_000 }, view.confirmedAt! + 40_000)).toBe(70);
    expect(displayedBroadcastSeconds({ ...view, sessionId: null }, view.confirmedAt! + 40_000)).toBe(60);
  });
  it("keeps the same broadcast clock across Shanghai midnight", async () => {
    const view: CompanionView = { ...await liveView(), confirmedAt: +new Date("2026-10-10T23:59:50+08:00") };
    expect(displayedBroadcastSeconds(view, +new Date("2026-10-11T00:00:10+08:00"))).toBe(80);
  });
  it("formats today's clock and cumulative hours", () => {
    expect(formatTodayDuration(5194)).toBe("01:26:34");
    expect(formatTotalDuration(138 * 3600 + 42 * 60)).toBe("138小时 42分");
  });
});

describe("independent realtime top polling", () => {
  it("polls every 2 seconds, pauses hidden pages and refreshes immediately when visible", async () => {
    let visible = true;
    const topFetch = vi.fn<typeof fetch>(async () => Response.json({ windows: [] }));
    const top = new CompanionTopClient(topFetch, () => visible);
    top.mount();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(4000);
    expect(topFetch).toHaveBeenCalledTimes(3);
    visible = false;
    await vi.advanceTimersByTimeAsync(6000);
    expect(topFetch).toHaveBeenCalledTimes(3);
    visible = true;
    await top.refresh();
    expect(topFetch).toHaveBeenCalledTimes(4);
    top.unmount();
    await vi.advanceTimersByTimeAsync(0);
  });
  it("single-flights slow ranking requests and retains the last successful list on errors", async () => {
    let resolve!: (value: Response) => void;
    const topFetch = vi.fn<typeof fetch>(() => new Promise((done) => { resolve = done; }));
    const top = new CompanionTopClient(topFetch, () => true);
    top.mount();
    await vi.advanceTimersByTimeAsync(6000);
    expect(topFetch).toHaveBeenCalledTimes(1);
    resolve(Response.json({ windows: [{ window: "1m", items: [{ content: "原始完整弹幕" }] }] }));
    await vi.advanceTimersByTimeAsync(0);
    const data = top.getSnapshot().data;
    topFetch.mockRejectedValue(new Error("offline"));
    await vi.advanceTimersByTimeAsync(2000);
    expect(top.getSnapshot()).toMatchObject({ data, interrupted: true });
    top.unmount();
    await vi.advanceTimersByTimeAsync(0);
  });
  it("hidden rankings never pause the independent presence protocol", async () => {
    const topFetch = vi.fn<typeof fetch>(async () => Response.json({ windows: [] }));
    const top = new CompanionTopClient(topFetch, () => false);
    await start(); top.mount();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(topFetch).not.toHaveBeenCalled();
    expect(seqs).toEqual([1, 2]);
    top.unmount();
    await vi.advanceTimersByTimeAsync(0);
  });
});
