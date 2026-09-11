import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";

const MAX_POSTER_BYTES = 4 * 1024 * 1024;
const BRIDGE_EVENT = "niu123:bridge";

type BridgeModule = typeof import("@/lib/webview-bridge");

type FakeBridgeWindow = {
  location: { origin: string; host: string; href: string };
  posted: string[];
  addEventListener: (type: string, listener: (event: Event) => void) => void;
  removeEventListener: (type: string, listener: (event: Event) => void) => void;
  dispatch: (detail: unknown) => void;
  Image?: unknown;
  ReactNativeWebView?: { postMessage: (message: string) => void };
};

function createFakeWindow(withNativeHost = true): FakeBridgeWindow {
  const listeners: Array<(event: Event) => void> = [];
  const posted: string[] = [];
  const fake: FakeBridgeWindow = {
    location: { origin: "https://niu123.net", host: "niu123.net", href: "https://niu123.net/ranking" },
    posted,
    addEventListener: (_type, listener) => { listeners.push(listener); },
    removeEventListener: () => {},
    dispatch: (detail) => {
      for (const listener of listeners) listener({ detail } as unknown as Event);
    },
  };
  if (withNativeHost) {
    fake.ReactNativeWebView = { postMessage: (message) => { posted.push(message); } };
  }
  return fake;
}

async function loadBridge(): Promise<BridgeModule> {
  vi.resetModules();
  return import("@/lib/webview-bridge");
}

function parsePosted(message: string) {
  return JSON.parse(message) as { v: number; id: string; type: string; payload: Record<string, unknown> };
}

/** Standard base64 body for a decoded byte length, padded like FileReader output. */
function base64BodyForBytes(bytes: number) {
  const remainder = bytes % 3;
  const padding = remainder === 0 ? "" : remainder === 1 ? "==" : "=";
  const length = Math.ceil(bytes / 3) * 4;
  return "A".repeat(length - padding.length) + padding;
}

function posterDataUrl(bytes: number, media: "image/png" | "image/jpeg" = "image/png") {
  return `data:${media};base64,${base64BodyForBytes(bytes)}`;
}

class FakeFileReader {
  result: string | null = null;
  error: unknown = null;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;

  readAsDataURL(blob: Blob) {
    void blob.arrayBuffer().then((buffer) => {
      this.result = `data:${blob.type};base64,${Buffer.from(buffer).toString("base64")}`;
      this.onload?.();
    });
  }
}

class FakeImage {
  decoding = "";
  naturalWidth = 1400;
  naturalHeight = 2000;
  width = 1400;
  height = 2000;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;

  set src(_value: string) {
    queueMicrotask(() => this.onload?.());
  }
}

function installJpegFallback(fake: FakeBridgeWindow, jpegDataUrl: string) {
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => ({ drawImage: () => {} }),
    toDataURL: () => jpegDataUrl,
  };
  fake.Image = FakeImage;
  vi.stubGlobal("document", { createElement: () => canvas });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("bridge transport", () => {
  it("detects the native host and stays inert in a normal browser", async () => {
    vi.stubGlobal("window", createFakeWindow(true));
    const bridge = await loadBridge();
    expect(bridge.isWebviewBridgeAvailable()).toBe(true);

    const browserWindow = createFakeWindow(false);
    vi.stubGlobal("window", browserWindow);
    const browserBridge = await loadBridge();
    expect(browserBridge.isWebviewBridgeAvailable()).toBe(false);
    expect(browserBridge.postOverlayState(true)).toBe(false);
    expect(browserBridge.sharePoster({ dataUrl: posterDataUrl(64) })).toEqual({ ok: false, reason: "unavailable" });
    expect(browserWindow.posted).toHaveLength(0);
  });

  it("posts the versioned envelope with a closed key set", async () => {
    const fake = createFakeWindow(true);
    vi.stubGlobal("window", fake);
    const bridge = await loadBridge();

    expect(bridge.postOverlayState(true)).toBe(true);
    const message = fake.posted.at(-1);
    expect(message).toBeDefined();
    const envelope = parsePosted(message!);
    expect(envelope.v).toBe(1);
    expect(envelope.id).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
    expect(envelope.type).toBe("overlay-state");
    expect(envelope.payload).toEqual({ open: true });
    expect(Object.keys(envelope).sort()).toEqual(["id", "payload", "type", "v"]);
  });
});

describe("poster data URL validation", () => {
  it("accepts only the documented media types and standard base64", async () => {
    vi.stubGlobal("window", createFakeWindow(true));
    const bridge = await loadBridge();

    expect(bridge.validatePosterDataUrl(posterDataUrl(3))).toMatchObject({ ok: true, mediaType: "image/png", bytes: 3 });
    expect(bridge.validatePosterDataUrl(posterDataUrl(3, "image/jpeg"))).toMatchObject({ ok: true, mediaType: "image/jpeg", bytes: 3 });
    expect(bridge.validatePosterDataUrl("data:image/webp;base64,AQID")).toEqual({ ok: false, reason: "unsupported-media-type" });
    expect(bridge.validatePosterDataUrl("data:image/png;base64,AQ ID")).toEqual({ ok: false, reason: "malformed" });
    expect(bridge.validatePosterDataUrl("data:image/png;base64,AQ-D")).toEqual({ ok: false, reason: "malformed" });
    expect(bridge.validatePosterDataUrl("data:image/png;base64,")).toEqual({ ok: false, reason: "malformed" });
    expect(bridge.validatePosterDataUrl("https://niu123.net/poster.png")).toEqual({ ok: false, reason: "malformed" });
    expect(bridge.validatePosterDataUrl(42)).toEqual({ ok: false, reason: "malformed" });
  });

  it("enforces the 4 MiB decoded limit at the boundary", async () => {
    vi.stubGlobal("window", createFakeWindow(true));
    const bridge = await loadBridge();

    const exact = bridge.validatePosterDataUrl(posterDataUrl(MAX_POSTER_BYTES));
    expect(exact).toMatchObject({ ok: true, bytes: MAX_POSTER_BYTES });
    expect(bridge.validatePosterDataUrl(posterDataUrl(MAX_POSTER_BYTES + 1))).toEqual({ ok: false, reason: "too-large" });
  });
});

describe("page → native messages", () => {
  it("refuses payloads that do not match the closed type shape", async () => {
    vi.stubGlobal("window", createFakeWindow(true));
    const bridge = await loadBridge();

    expect(bridge.createBridgeEnvelope("overlay-state", { open: true })).not.toBeNull();
    expect(bridge.createBridgeEnvelope("overlay-state", { open: "yes" })).toBeNull();
    expect(bridge.createBridgeEnvelope("overlay-state", { open: true, extra: 1 })).toBeNull();
    expect(bridge.createBridgeEnvelope("share-text", { url: "/people" })).not.toBeNull();
    expect(bridge.createBridgeEnvelope("share-text", { url: "" })).toBeNull();
    expect(bridge.createBridgeEnvelope("share-text", { url: "x".repeat(2049) })).toBeNull();
    expect(bridge.createBridgeEnvelope("share-text", { url: "/people", title: "x".repeat(201) })).toBeNull();
    expect(bridge.createBridgeEnvelope("share-poster", { dataUrl: posterDataUrl(8) })).not.toBeNull();
    expect(bridge.createBridgeEnvelope("share-poster", { dataUrl: "data:text/plain;base64,AQID" })).toBeNull();
    expect(bridge.createBridgeEnvelope("share-poster", { dataUrl: posterDataUrl(8), fileName: "x".repeat(201) })).toBeNull();
    expect(bridge.createBridgeEnvelope("open-url" as never, {})).toBeNull();
  });

  it("posts a validated share-poster envelope", async () => {
    const fake = createFakeWindow(true);
    vi.stubGlobal("window", fake);
    const bridge = await loadBridge();

    const dataUrl = posterDataUrl(2048);
    expect(bridge.sharePoster({ dataUrl, fileName: "board.png", title: "榜单" })).toEqual({ ok: true });
    const envelope = parsePosted(fake.posted.at(-1)!);
    expect(envelope.type).toBe("share-poster");
    expect(envelope.payload).toEqual({ dataUrl, fileName: "board.png", title: "榜单" });
  });

  it("refuses an oversized poster instead of raising the limit", async () => {
    const fake = createFakeWindow(true);
    vi.stubGlobal("window", fake);
    const bridge = await loadBridge();

    expect(bridge.sharePoster({ dataUrl: posterDataUrl(MAX_POSTER_BYTES + 1) }))
      .toEqual({ ok: false, reason: "too-large" });
    expect(fake.posted).toHaveLength(0);
  });

  it("only posts share-text for trusted same-site URLs", async () => {
    const fake = createFakeWindow(true);
    vi.stubGlobal("window", fake);
    const bridge = await loadBridge();

    expect(bridge.shareText({ url: "/people", title: "People" })).toBe(true);
    expect(parsePosted(fake.posted.at(-1)!).payload).toEqual({
      url: "https://niu123.net/people",
      title: "People",
    });
    expect(bridge.shareText({ url: "https://evil.example/steal" })).toBe(false);
    expect(bridge.shareText({ url: "javascript:alert(1)" })).toBe(false);
    expect(fake.posted).toHaveLength(1);
  });

  it("converts an already-generated Blob with FileReader before posting", async () => {
    const fake = createFakeWindow(true);
    vi.stubGlobal("window", fake);
    vi.stubGlobal("FileReader", FakeFileReader);
    const bridge = await loadBridge();

    const blob = new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" });
    expect(await bridge.sharePosterBlob({ blob, fileName: "board.png", title: "榜单" })).toEqual({ ok: true });
    const envelope = parsePosted(fake.posted.at(-1)!);
    expect(envelope.type).toBe("share-poster");
    expect(String(envelope.payload.dataUrl)).toMatch(/^data:image\/png;base64,/);
    expect(envelope.payload.fileName).toBe("board.png");
  });

  it("recompresses an oversized PNG to JPEG before posting", async () => {
    const fake = createFakeWindow(true);
    installJpegFallback(fake, posterDataUrl(1024, "image/jpeg"));
    vi.stubGlobal("window", fake);
    vi.stubGlobal("FileReader", FakeFileReader);
    const bridge = await loadBridge();

    const blob = new Blob([new Uint8Array(MAX_POSTER_BYTES + 64)], { type: "image/png" });
    expect(await bridge.sharePosterBlob({ blob, fileName: "board", title: "榜单" })).toEqual({ ok: true });
    expect(String(parsePosted(fake.posted.at(-1)!).payload.dataUrl)).toMatch(/^data:image\/jpeg;base64,/);
  });

  it("fails safely when even JPEG recompression cannot satisfy the limit", async () => {
    const fake = createFakeWindow(true);
    installJpegFallback(fake, posterDataUrl(MAX_POSTER_BYTES + 1, "image/jpeg"));
    vi.stubGlobal("window", fake);
    vi.stubGlobal("FileReader", FakeFileReader);
    const bridge = await loadBridge();

    const blob = new Blob([new Uint8Array(MAX_POSTER_BYTES + 64)], { type: "image/png" });
    expect(await bridge.sharePosterBlob({ blob })).toEqual({ ok: false, reason: "too-large" });
    expect(fake.posted).toHaveLength(0);
  });
});

describe("native → page messages", () => {
  it("parses only the closed control-message set", async () => {
    const bridge = await loadBridge();

    expect(bridge.parseBridgeRequest(JSON.stringify({ v: 1, id: "n-1", type: "request-overlay-state" })))
      .toEqual({ type: "request-overlay-state", id: "n-1" });
    expect(bridge.parseBridgeRequest(JSON.stringify({ v: 1, type: "close-overlay" })))
      .toEqual({ type: "close-overlay", id: null });
    expect(bridge.parseBridgeRequest(JSON.stringify({ v: 1, type: "close-overlay", payload: {} }))).not.toBeNull();
    expect(bridge.parseBridgeRequest(JSON.stringify({ v: 1, type: "close-overlay", payload: { open: true } }))).toBeNull();
    expect(bridge.parseBridgeRequest(JSON.stringify({ v: 2, type: "close-overlay" }))).toBeNull();
    expect(bridge.parseBridgeRequest(JSON.stringify({ v: 1, type: "share-poster", payload: {} }))).toBeNull();
    expect(bridge.parseBridgeRequest(JSON.stringify({ v: 1, type: "close-overlay", extra: true }))).toBeNull();
    expect(bridge.parseBridgeRequest(JSON.stringify({ v: 1, type: "close-overlay", id: "bad id" }))).toBeNull();
    expect(bridge.parseBridgeRequest("not json")).toBeNull();
    expect(bridge.parseBridgeRequest({ v: 1, type: "close-overlay" })).toBeNull();
  });

  it("never accepts an unknown or arbitrary native command", async () => {
    const fake = createFakeWindow(true);
    vi.stubGlobal("window", fake);
    const bridge = await loadBridge();
    bridge.registerWebviewOverlay(() => { throw new Error("must not close"); });
    const before = fake.posted.length;

    for (const detail of [
      "not json",
      JSON.stringify({ v: 2, type: "close-overlay" }),
      JSON.stringify({ v: 1, type: "share-poster", payload: { dataUrl: posterDataUrl(4) } }),
      JSON.stringify({ v: 1, type: "close-overlay", extra: true }),
      JSON.stringify({ v: 1, type: "close-overlay", id: "bad id" }),
    ]) {
      fake.dispatch(detail);
    }

    expect(fake.posted).toHaveLength(before);
  });
});

const bridgeSource = readFileSync("lib/webview-bridge.ts", "utf8");

describe("bridge security surface", () => {
  it("uses no eval or dynamically constructed code", () => {
    expect(bridgeSource).not.toMatch(/\beval\s*\(/);
    expect(bridgeSource).not.toMatch(/\bFunction\s*\(/);
  });

  it("reads no cookies, storage, tokens, or account data", () => {
    expect(bridgeSource).not.toContain("document.cookie");
    expect(bridgeSource).not.toContain("localStorage");
    expect(bridgeSource).not.toContain("sessionStorage");
    expect(bridgeSource).not.toContain("navigator.clipboard");
    expect(bridgeSource).not.toContain("credentials");
  });

  it("does not synthesize Escape or fabricate history entries", () => {
    expect(bridgeSource).not.toContain("KeyboardEvent");
    expect(bridgeSource).not.toContain("dispatchEvent");
    expect(bridgeSource).not.toContain("pushState");
    expect(bridgeSource).not.toContain("replaceState");
  });

  it("keeps both type sets closed", () => {
    expect(bridgeSource).toContain('"overlay-state" | "share-text" | "share-poster"');
    expect(bridgeSource).toContain('"request-overlay-state" | "close-overlay"');
    expect(BRIDGE_EVENT).toBe("niu123:bridge");
  });
});
