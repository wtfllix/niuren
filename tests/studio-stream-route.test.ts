import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ identity: vi.fn() }));
vi.mock("@/lib/comment-admin", () => ({ getCommentAdminIdentity: mocks.identity }));

const roomId = "12345678-1234-4234-8234-123456789012";
const token = "server-only-read-token";
const fallbackToken = "server-only-admin-fallback-token";

function roomResponse() {
  return new Response(JSON.stringify([{
    id: roomId,
    external_room_id: "studio-room",
    anchor_name: "主播",
    runtime_status: "listening",
    last_checked_at: null,
    last_message_at: null,
  }]), { status: 200, headers: { "Content-Type": "application/json" } });
}

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("DANMU_API_BASE_URL", "https://listener.example.com");
  vi.stubEnv("DANMU_API_TOKEN", token);
  vi.stubEnv("ADMIN_API_TOKEN", fallbackToken);
  vi.stubEnv("DANMU_EXTERNAL_ROOM_ID", "studio-room");
  mocks.identity.mockResolvedValue({ email: "owner@example.com" });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("studio SSE proxy", () => {
  it("streams the upstream body with safe SSE headers and forwards Last-Event-ID", async () => {
    const encoder = new TextEncoder();
    const upstreamBody = new ReadableStream({
      start(controller) { controller.enqueue(encoder.encode("event: chat\nid: 43\ndata: {}\n\n")); },
    });
    let upstreamSignal: AbortSignal | undefined;
    const fetcher = vi.fn(async (input: URL | RequestInfo, init?: RequestInit) => {
      const url = new URL(input instanceof URL ? input : input.toString());
      if (url.pathname === "/api/v1/rooms") return roomResponse();
      upstreamSignal = init?.signal ?? undefined;
      expect(url.pathname).toBe(`/api/v1/rooms/${roomId}/events`);
      const headers = new Headers(init?.headers);
      expect(headers.get("Authorization")).toBe(`Bearer ${token}`);
      expect(headers.get("Accept")).toBe("text/event-stream");
      expect(headers.get("Last-Event-ID")).toBe("42");
      return new Response(upstreamBody, { status: 200, headers: { "Content-Type": "text/event-stream" } });
    });
    vi.stubGlobal("fetch", fetcher);
    const controller = new AbortController();
    const { GET } = await import("@/app/api/v1/danmu/studio/stream/route");
    const response = await GET(new Request("https://niu123.net/api/v1/danmu/studio/stream", {
      headers: { "Last-Event-ID": "42" },
      signal: controller.signal,
    }));

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("text/event-stream; charset=utf-8");
    expect(response.headers.get("Cache-Control")).toBe("no-cache, no-transform");
    expect(response.headers.get("X-Accel-Buffering")).toBe("no");
    expect([...response.headers.values()].join(" ")).not.toContain(token);
    const reader = response.body!.getReader();
    expect(new TextDecoder().decode((await reader.read()).value)).toContain("event: chat");
    controller.abort();
    expect(upstreamSignal?.aborted).toBe(true);
    await reader.cancel();
  });

  it("cancels the upstream reader when the downstream response is cancelled", async () => {
    const cancelled = vi.fn();
    const upstreamBody = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(": heartbeat\n\n"));
      },
      cancel: cancelled,
    });
    vi.stubGlobal("fetch", vi.fn(async (input: URL | RequestInfo) => {
      const url = new URL(input instanceof URL ? input : input.toString());
      return url.pathname === "/api/v1/rooms"
        ? roomResponse()
        : new Response(upstreamBody, { status: 200, headers: { "Content-Type": "text/event-stream" } });
    }));
    const { GET } = await import("@/app/api/v1/danmu/studio/stream/route");
    const response = await GET(new Request("https://niu123.net/api/v1/danmu/studio/stream"));
    const reader = response.body!.getReader();
    await reader.read();
    await reader.cancel("browser closed");
    expect(cancelled).toHaveBeenCalledWith("browser closed");
  });

  it("uses ADMIN_API_TOKEN only as a server-side fallback", async () => {
    vi.stubEnv("DANMU_API_TOKEN", "");
    const fetcher = vi.fn(async (input: URL | RequestInfo, init?: RequestInit) => {
      const url = new URL(input instanceof URL ? input : input.toString());
      if (url.pathname === "/api/v1/rooms") {
        expect(new Headers(init?.headers).get("Authorization")).toBe(`Bearer ${fallbackToken}`);
        return roomResponse();
      }
      expect(new Headers(init?.headers).get("Authorization")).toBe(`Bearer ${fallbackToken}`);
      expect(url.search).toBe("");
      return new Response(": heartbeat\n\n", { status: 200, headers: { "Content-Type": "text/event-stream" } });
    });
    vi.stubGlobal("fetch", fetcher);
    const { GET } = await import("@/app/api/v1/danmu/studio/stream/route");
    const response = await GET(new Request("https://niu123.net/api/v1/danmu/studio/stream"));
    expect(response.status).toBe(200);
    expect(JSON.stringify([...response.headers])).not.toContain(fallbackToken);
    await response.body?.cancel();
  });

  it("returns a generic upstream error without leaking credentials", async () => {
    const fetcher = vi.fn(async (input: URL | RequestInfo) => {
      const url = new URL(input instanceof URL ? input : input.toString());
      return url.pathname === "/api/v1/rooms"
        ? roomResponse()
        : new Response(`invalid ${token}`, { status: 401, headers: { "Content-Type": "text/plain" } });
    });
    vi.stubGlobal("fetch", fetcher);
    const { GET } = await import("@/app/api/v1/danmu/studio/stream/route");
    const response = await GET(new Request("https://niu123.net/api/v1/danmu/studio/stream"));
    expect(response.status).toBe(502);
    expect(await response.text()).toContain("实时事件流暂时不可用");
    expect(JSON.stringify([...response.headers])).not.toContain(token);
  });

  it("rejects unauthorized browsers before contacting the listener", async () => {
    mocks.identity.mockResolvedValueOnce(null);
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    const { GET } = await import("@/app/api/v1/danmu/studio/stream/route");
    const response = await GET(new Request("https://niu123.net/api/v1/danmu/studio/stream"));
    expect(response.status).toBe(401);
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe("studio bootstrap authorization", () => {
  it("rejects unauthorized browsers before contacting the listener", async () => {
    mocks.identity.mockResolvedValueOnce(null);
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    const { GET } = await import("@/app/api/v1/danmu/studio/bootstrap/route");
    const response = await GET(new Request("https://niu123.net/api/v1/danmu/studio/bootstrap"));
    expect(response.status).toBe(401);
    expect(fetcher).not.toHaveBeenCalled();
  });
});
