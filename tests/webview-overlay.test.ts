import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";

type BridgeModule = typeof import("@/lib/webview-bridge");

type FakeBridgeWindow = {
  location: { origin: string; host: string; href: string };
  posted: string[];
  addEventListener: (type: string, listener: (event: Event) => void) => void;
  removeEventListener: (type: string, listener: (event: Event) => void) => void;
  dispatch: (detail: unknown) => void;
  ReactNativeWebView?: { postMessage: (message: string) => void };
};

function createFakeWindow(): FakeBridgeWindow {
  const listeners: Array<(event: Event) => void> = [];
  const posted: string[] = [];
  return {
    location: { origin: "https://niu123.net", host: "niu123.net", href: "https://niu123.net/ranking" },
    posted,
    addEventListener: (_type, listener) => { listeners.push(listener); },
    removeEventListener: () => {},
    dispatch: (detail) => {
      for (const listener of listeners) listener({ detail } as unknown as Event);
    },
    ReactNativeWebView: { postMessage: (message) => { posted.push(message); } },
  };
}

async function loadBridge(): Promise<BridgeModule> {
  vi.resetModules();
  return import("@/lib/webview-bridge");
}

function postedStates(fake: FakeBridgeWindow) {
  return fake.posted.map((message) => {
    const envelope = JSON.parse(message) as { type: string; payload: { open: boolean } };
    return { type: envelope.type, open: envelope.payload.open };
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Android back overlay stack", () => {
  it("pushes overlay-state on transitions and on request", async () => {
    const fake = createFakeWindow();
    vi.stubGlobal("window", fake);
    const bridge = await loadBridge();

    const first = bridge.registerWebviewOverlay(() => {});
    expect(postedStates(fake)).toEqual([{ type: "overlay-state", open: true }]);

    const second = bridge.registerWebviewOverlay(() => {});
    expect(postedStates(fake)).toHaveLength(1);

    bridge.unregisterWebviewOverlay(second);
    expect(postedStates(fake)).toHaveLength(1);
    expect(bridge.hasOpenWebviewOverlay()).toBe(true);

    bridge.unregisterWebviewOverlay(first);
    expect(postedStates(fake)).toEqual([
      { type: "overlay-state", open: true },
      { type: "overlay-state", open: false },
    ]);
    expect(bridge.hasOpenWebviewOverlay()).toBe(false);
  });

  it("closes the topmost overlay on close-overlay and reports the remaining state", async () => {
    const fake = createFakeWindow();
    vi.stubGlobal("window", fake);
    const bridge = await loadBridge();
    const closed: string[] = [];
    bridge.registerWebviewOverlay(() => closed.push("first"));
    bridge.registerWebviewOverlay(() => closed.push("second"));
    const before = fake.posted.length;

    fake.dispatch(JSON.stringify({ v: 1, id: "n-1", type: "close-overlay" }));
    expect(closed).toEqual(["second"]);
    expect(bridge.hasOpenWebviewOverlay()).toBe(true);
    expect(fake.posted).toHaveLength(before);

    fake.dispatch(JSON.stringify({ v: 1, id: "n-2", type: "close-overlay" }));
    expect(closed).toEqual(["second", "first"]);
    expect(postedStates(fake).at(-1)).toEqual({ type: "overlay-state", open: false });
  });

  it("reports the current state when native asks for it", async () => {
    const fake = createFakeWindow();
    vi.stubGlobal("window", fake);
    const bridge = await loadBridge();
    bridge.registerWebviewOverlay(() => {});
    const before = fake.posted.length;

    fake.dispatch(JSON.stringify({ v: 1, id: "n-3", type: "request-overlay-state" }));
    expect(fake.posted).toHaveLength(before + 1);
    expect(postedStates(fake).at(-1)).toEqual({ type: "overlay-state", open: true });
  });

  it("answers close-overlay with an explicit closed state when nothing is open", async () => {
    const fake = createFakeWindow();
    vi.stubGlobal("window", fake);
    const bridge = await loadBridge();
    // SiteNavigation's hook installs the listener on mount, before any overlay opens.
    bridge.ensureWebviewBridgeListener();

    fake.dispatch(JSON.stringify({ v: 1, id: "n-4", type: "close-overlay" }));
    expect(postedStates(fake)).toEqual([{ type: "overlay-state", open: false }]);
    expect(bridge.closeTopWebviewOverlay()).toBe(false);

    fake.dispatch(JSON.stringify({ v: 1, id: "n-5", type: "request-overlay-state" }));
    expect(postedStates(fake)).toEqual([
      { type: "overlay-state", open: false },
      { type: "overlay-state", open: false },
    ]);
  });
});

const personModal = readFileSync("components/person-modal.tsx", "utf8");
const timelineModal = readFileSync("components/timeline-event-modal.tsx", "utf8");
const siteNavigation = readFileSync("components/site-navigation.tsx", "utf8");
const rankingBoard = readFileSync("components/ranking-board.tsx", "utf8");
const shanghaiSummary = readFileSync("components/shanghai-prediction-summary.tsx", "utf8");
const bridgeSource = readFileSync("lib/webview-bridge.ts", "utf8");

describe("integrated overlay scope", () => {
  it("registers each overlay required by the mobile back behavior", () => {
    expect(personModal).toContain("useWebviewOverlay(true, onClose)");
    expect(timelineModal).toContain("useWebviewOverlay(true, onClose)");
    expect(siteNavigation).toContain("useWebviewOverlay(openMenu !== null, () => setOpenMenu(null))");
    expect(rankingBoard).toContain("useWebviewOverlay(rankPickerId !== null");
    expect(rankingBoard).toContain("useWebviewOverlay(sharePreview !== null");
  });

  it("closes overlays through React state, not simulated Escape or fake history", () => {
    for (const source of [personModal, timelineModal, siteNavigation, rankingBoard, bridgeSource]) {
      expect(source).not.toContain("new KeyboardEvent");
      expect(source).not.toContain("pushState");
      expect(source).not.toContain("replaceState");
    }
  });
});

describe("APP-013 poster sharing", () => {
  it("prefers the native share-poster bridge in the approved WebView", () => {
    expect(rankingBoard).toContain("isWebviewBridgeAvailable()");
    expect(rankingBoard).toContain("sharePosterBlob(");
    expect(shanghaiSummary).toContain("isWebviewBridgeAvailable()");
    expect(shanghaiSummary).toContain("sharePosterBlob(");
  });

  it("keeps the normal-browser share and download fallback intact", () => {
    expect(rankingBoard).toContain("await navigator.share({");
    expect(rankingBoard).toContain("downloadShareImage()");
    expect(rankingBoard).toContain("copyRankingPoster(");
    expect(shanghaiSummary).toContain("supportsNativeFileShare(file)");
    expect(shanghaiSummary).toContain("link.download = posterFilename");
  });

  it("converts the generated Blob with FileReader instead of redrawing it", () => {
    expect(bridgeSource).toContain("reader.readAsDataURL(blob)");
    expect(bridgeSource).toContain("MAX_POSTER_BYTES = 4 * 1024 * 1024");
  });

  it("adds no gallery or permission surface", () => {
    for (const source of [bridgeSource, rankingBoard, shanghaiSummary]) {
      expect(source).not.toMatch(/mediaLibrary|requestPermissions|saveToGallery|MEDIA_LIBRARY/i);
    }
  });
});
