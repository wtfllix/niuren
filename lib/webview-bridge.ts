/**
 * Website half of the APP-019 WebView bridge.
 *
 * The frozen protocol lives in `docs/app/webview-bridge.md`. It is deliberately
 * tiny and closed:
 *
 * - page → native: `overlay-state`, `share-text`, `share-poster`
 * - native → page: `request-overlay-state`, `close-overlay`
 *
 * There is no generic "call native" message, no `eval`, and nothing here reads
 * cookies, tokens, account data or production configuration. Every message the
 * page sends is built from a closed payload shape, so the adapter cannot become
 * an account or diagnostics channel.
 */

export const BRIDGE_EVENT_NAME = "niu123:bridge";
export const BRIDGE_VERSION = 1;

/** Largest decoded poster the native half accepts, in bytes (4 MiB). */
export const MAX_POSTER_BYTES = 4 * 1024 * 1024;
export const MAX_FILE_NAME_HINT_LENGTH = 200;
export const MAX_TITLE_LENGTH = 200;
export const MAX_SHARE_URL_LENGTH = 2048;

const ENVELOPE_KEYS = ["v", "id", "type", "payload"] as const;
const OVERLAY_STATE_KEYS = ["open"] as const;
const SHARE_TEXT_KEYS = ["url", "title"] as const;
const SHARE_POSTER_KEYS = ["dataUrl", "fileName", "title"] as const;

const MESSAGE_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const MEDIA_TYPE_PATTERN = /^image\/(png|jpeg);base64$/;
// Standard base64 only: no whitespace and none of the URL-safe `-`/`_` alphabet.
const BASE64_BODY_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;

/** JPEG qualities tried, in order, when an oversized PNG must be recompressed. */
const JPEG_FALLBACK_QUALITIES = [0.85, 0.7, 0.55, 0.4] as const;

export type InboundBridgeType = "overlay-state" | "share-text" | "share-poster";
export type OutboundBridgeType = "request-overlay-state" | "close-overlay";

export type BridgeEnvelope = {
  v: typeof BRIDGE_VERSION;
  id: string;
  type: InboundBridgeType;
  payload: Record<string, unknown>;
};

export type PosterDataUrlResult =
  | { ok: true; dataUrl: string; mediaType: "image/png" | "image/jpeg"; bytes: number }
  | { ok: false; reason: "malformed" | "unsupported-media-type" | "too-large" };

export type PosterShareResult =
  | { ok: true }
  | {
      ok: false;
      reason:
        | "unavailable"
        | "empty"
        | "malformed"
        | "unsupported-media-type"
        | "too-large"
        | "encode-failed";
    };

type ReactNativeWebViewHost = { postMessage: (message: string) => void };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, keys: readonly string[]) {
  return Object.keys(value).every((key) => keys.includes(key));
}

function isBoundedText(value: unknown, maximum: number): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= maximum;
}

/** Returns the approved native host, or null in a normal browser. */
function webviewHost(): ReactNativeWebViewHost | null {
  if (typeof window === "undefined") return null;
  const host = (window as unknown as { ReactNativeWebView?: unknown }).ReactNativeWebView;
  if (!isPlainObject(host)) return null;
  const postMessage = host.postMessage;
  if (typeof postMessage !== "function") return null;
  return { postMessage: (message: string) => postMessage.call(host, message) };
}

export function isWebviewBridgeAvailable(): boolean {
  return webviewHost() !== null;
}

let messageSequence = 0;

function nextMessageId() {
  messageSequence += 1;
  return `p-${Date.now().toString(36)}-${messageSequence.toString(36)}`;
}

/**
 * Validates a page-generated poster data URL against the bridge contract.
 * The media type is an allowlist, whitespace and the URL-safe base64 alphabet
 * are refused, and the decoded size is derived from the body itself.
 */
export function validatePosterDataUrl(value: unknown): PosterDataUrlResult {
  if (typeof value !== "string" || !value.startsWith("data:")) {
    return { ok: false, reason: "malformed" };
  }
  const comma = value.indexOf(",");
  if (comma < 0) return { ok: false, reason: "malformed" };

  const header = value.slice("data:".length, comma);
  const body = value.slice(comma + 1);
  const media = MEDIA_TYPE_PATTERN.exec(header);
  if (!media) return { ok: false, reason: "unsupported-media-type" };
  if (body.length % 4 !== 0 || !BASE64_BODY_PATTERN.test(body)) {
    return { ok: false, reason: "malformed" };
  }

  const padding = body.endsWith("==") ? 2 : body.endsWith("=") ? 1 : 0;
  const bytes = (body.length / 4) * 3 - padding;
  if (bytes > MAX_POSTER_BYTES) return { ok: false, reason: "too-large" };

  return {
    ok: true,
    dataUrl: value,
    mediaType: media[1] === "png" ? "image/png" : "image/jpeg",
    bytes,
  };
}

/** Builds a validated envelope, or null when the payload does not match its type. */
export function createBridgeEnvelope(
  type: InboundBridgeType,
  payload: Record<string, unknown>,
): BridgeEnvelope | null {
  if (!isPlainObject(payload)) return null;

  if (type === "overlay-state") {
    if (!hasOnlyKeys(payload, OVERLAY_STATE_KEYS)) return null;
    if (typeof payload.open !== "boolean") return null;
  } else if (type === "share-text") {
    if (!hasOnlyKeys(payload, SHARE_TEXT_KEYS)) return null;
    if (!isBoundedText(payload.url, MAX_SHARE_URL_LENGTH)) return null;
    if (payload.title !== undefined && !isBoundedText(payload.title, MAX_TITLE_LENGTH)) return null;
  } else if (type === "share-poster") {
    if (!hasOnlyKeys(payload, SHARE_POSTER_KEYS)) return null;
    if (!validatePosterDataUrl(payload.dataUrl).ok) return null;
    if (payload.fileName !== undefined && !isBoundedText(payload.fileName, MAX_FILE_NAME_HINT_LENGTH)) return null;
    if (payload.title !== undefined && !isBoundedText(payload.title, MAX_TITLE_LENGTH)) return null;
  } else {
    return null;
  }

  return { v: BRIDGE_VERSION, id: nextMessageId(), type, payload };
}

/**
 * Parses a native → page `niu123:bridge` event detail.
 *
 * `docs/app/webview-bridge.md` §1/§7 describe the page check as "validate `v`,
 * dispatch on `type`", so an omitted `id`/`payload` on a control message is
 * tolerated while any extra key, wrong version or unknown type is refused.
 * Unknown types simply produce no action; the page has no generic native call.
 */
export function parseBridgeRequest(detail: unknown): { type: OutboundBridgeType; id: string | null } | null {
  if (typeof detail !== "string" || detail.length === 0) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(detail);
  } catch {
    return null;
  }
  if (!isPlainObject(parsed)) return null;
  if (!hasOnlyKeys(parsed, ENVELOPE_KEYS)) return null;
  if (parsed.v !== BRIDGE_VERSION) return null;
  if (parsed.type !== "request-overlay-state" && parsed.type !== "close-overlay") return null;
  if (parsed.id !== undefined && (typeof parsed.id !== "string" || !MESSAGE_ID_PATTERN.test(parsed.id))) {
    return null;
  }
  if (parsed.payload !== undefined && parsed.payload !== null) {
    if (!isPlainObject(parsed.payload) || Object.keys(parsed.payload).length > 0) return null;
  }

  return { type: parsed.type, id: typeof parsed.id === "string" ? parsed.id : null };
}

/** Posts one validated inbound message. Returns false when there is no native host. */
export function postBridgeMessage(type: InboundBridgeType, payload: Record<string, unknown>): boolean {
  const host = webviewHost();
  if (!host) return false;
  const envelope = createBridgeEnvelope(type, payload);
  if (!envelope) return false;
  try {
    host.postMessage(JSON.stringify(envelope));
    return true;
  } catch {
    return false;
  }
}

export function postOverlayState(open: boolean): boolean {
  return postBridgeMessage("overlay-state", { open });
}

function resolveTrustedShareUrl(value: string): string | null {
  if (typeof value !== "string" || value.length === 0 || value.length > MAX_SHARE_URL_LENGTH) return null;
  if (typeof window === "undefined") return null;

  const origin = (window as unknown as { location?: { origin?: unknown; host?: unknown } }).location;
  if (!origin || typeof origin.origin !== "string") return null;

  let resolved: URL;
  try {
    resolved = new URL(value, origin.origin);
  } catch {
    return null;
  }

  const sameOrigin = resolved.origin === origin.origin;
  const productionSite = resolved.protocol === "https:"
    && (resolved.host === "niu123.net" || resolved.host === "www.niu123.net");
  if (!sameOrigin && !productionSite) return null;

  const normalized = resolved.toString();
  return normalized.length <= MAX_SHARE_URL_LENGTH ? normalized : null;
}

/**
 * Asks the native app to share a page URL. Only same-origin (or the production
 * site's own) pages are posted; the app re-validates the same policy anyway.
 */
export function shareText(input: { url: string; title?: string }): boolean {
  const url = resolveTrustedShareUrl(input.url);
  if (!url) return false;
  if (input.title !== undefined && !isBoundedText(input.title, MAX_TITLE_LENGTH)) return false;
  const payload: Record<string, unknown> = { url };
  if (input.title !== undefined) payload.title = input.title;
  return postBridgeMessage("share-text", payload);
}

/**
 * Posts an already-encoded poster data URL. Fails closed on any contract
 * violation so callers can keep the normal browser fallback.
 */
export function sharePoster(input: { dataUrl: string; fileName?: string; title?: string }): PosterShareResult {
  if (!isWebviewBridgeAvailable()) return { ok: false, reason: "unavailable" };

  const validation = validatePosterDataUrl(input.dataUrl);
  if (!validation.ok) return { ok: false, reason: validation.reason };

  const payload: Record<string, unknown> = { dataUrl: validation.dataUrl };
  if (input.fileName !== undefined) {
    if (!isBoundedText(input.fileName, MAX_FILE_NAME_HINT_LENGTH)) return { ok: false, reason: "malformed" };
    payload.fileName = input.fileName;
  }
  if (input.title !== undefined) {
    if (!isBoundedText(input.title, MAX_TITLE_LENGTH)) return { ok: false, reason: "malformed" };
    payload.title = input.title;
  }

  return postBridgeMessage("share-poster", payload) ? { ok: true } : { ok: false, reason: "unavailable" };
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    if (typeof FileReader === "undefined") {
      reject(new Error("FileReader-unavailable"));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("read-failed"));
    };
    reader.onerror = () => reject(reader.error ?? new Error("read-failed"));
    reader.readAsDataURL(blob);
  });
}

function loadImageElement(source: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new window.Image();
    image.decoding = "async";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("image-load-failed"));
    image.src = source;
  });
}

/**
 * Narrow JPEG fallback for a poster whose PNG encoding exceeds the 4 MiB
 * decoded limit. This only shrinks the encoding; the poster is not redrawn or
 * resized. Returns null when the fallback cannot produce an acceptable payload.
 */
async function recompressPosterToJpeg(blob: Blob, quality: number): Promise<string | null> {
  if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function") return null;
  const objectUrl = URL.createObjectURL(blob);
  try {
    const image = await loadImageElement(objectUrl);
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth || image.width;
    canvas.height = image.naturalHeight || image.height;
    if (!canvas.width || !canvas.height) return null;
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.drawImage(image, 0, 0);
    return canvas.toDataURL("image/jpeg", quality);
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Converts an already-generated poster Blob with `FileReader.readAsDataURL()`
 * and posts it through `share-poster`. An oversized PNG is re-encoded as JPEG
 * (the contract's other accepted media type); if it still cannot fit, the
 * caller is told to keep the existing browser/download fallback.
 */
export async function sharePosterBlob(input: {
  blob: Blob;
  fileName?: string;
  title?: string;
}): Promise<PosterShareResult> {
  if (!isWebviewBridgeAvailable()) return { ok: false, reason: "unavailable" };
  if (!(input.blob instanceof Blob)) return { ok: false, reason: "malformed" };
  if (input.blob.size === 0) return { ok: false, reason: "empty" };

  ensureWebviewBridgeListener();

  let dataUrl: string;
  try {
    dataUrl = await readBlobAsDataUrl(input.blob);
  } catch {
    return { ok: false, reason: "encode-failed" };
  }

  const validation = validatePosterDataUrl(dataUrl);
  if (validation.ok) {
    return sharePoster({ dataUrl, fileName: input.fileName, title: input.title });
  }

  if (validation.reason === "too-large" && input.blob.type === "image/png") {
    for (const quality of JPEG_FALLBACK_QUALITIES) {
      const jpegDataUrl = await recompressPosterToJpeg(input.blob, quality);
      if (!jpegDataUrl) return { ok: false, reason: "encode-failed" };
      const jpegValidation = validatePosterDataUrl(jpegDataUrl);
      if (jpegValidation.ok) {
        return sharePoster({ dataUrl: jpegDataUrl, fileName: input.fileName, title: input.title });
      }
      if (jpegValidation.reason !== "too-large") return { ok: false, reason: jpegValidation.reason };
    }
    // Recompression was not enough: fail safely and let the browser path run.
    return { ok: false, reason: "too-large" };
  }

  return { ok: false, reason: validation.reason };
}

type OverlayEntry = { id: string; close: () => void };

const overlayStack: OverlayEntry[] = [];
let overlaySequence = 0;
let lastPostedOpen: boolean | null = null;
let listenerInstalled = false;

export function hasOpenWebviewOverlay(): boolean {
  return overlayStack.length > 0;
}

/**
 * Registers an open React overlay and its close callback. Registration order is
 * stacking order, so the most recently opened overlay is the one Android back
 * closes first. No Escape event is synthesized and no history entry is created.
 */
export function registerWebviewOverlay(close: () => void): string {
  overlaySequence += 1;
  const id = `o-${overlaySequence.toString(36)}`;
  overlayStack.push({ id, close });
  ensureWebviewBridgeListener();
  syncOverlayState();
  return id;
}

export function unregisterWebviewOverlay(id: string): void {
  const index = overlayStack.findIndex((entry) => entry.id === id);
  if (index === -1) return;
  overlayStack.splice(index, 1);
  syncOverlayState();
}

/** Closes the topmost supported overlay. Returns false when none is open. */
export function closeTopWebviewOverlay(): boolean {
  const top = overlayStack.pop();
  if (!top) return false;
  try {
    top.close();
  } finally {
    syncOverlayState();
  }
  return true;
}

function syncOverlayState(): void {
  const isOpen = overlayStack.length > 0;
  if (lastPostedOpen === isOpen) return;
  lastPostedOpen = isOpen;
  postOverlayState(isOpen);
}

function handleBridgeEvent(event: Event) {
  const request = parseBridgeRequest((event as CustomEvent<unknown>).detail);
  if (!request) return;

  if (request.type === "request-overlay-state") {
    const isOpen = overlayStack.length > 0;
    lastPostedOpen = isOpen;
    postOverlayState(isOpen);
    return;
  }

  if (!closeTopWebviewOverlay()) {
    lastPostedOpen = false;
    postOverlayState(false);
  }
}

/**
 * Installs the single `niu123:bridge` listener. Safe to call repeatedly and in
 * a normal browser, where it does nothing because no native host exists.
 */
export function ensureWebviewBridgeListener(): void {
  if (listenerInstalled) return;
  if (typeof window === "undefined" || typeof window.addEventListener !== "function") return;
  window.addEventListener(BRIDGE_EVENT_NAME, handleBridgeEvent);
  listenerInstalled = true;
}
