# WebView bridge — website integration record

Tracks the website half of `APP-019` (typed, redacted WebView bridge) and
`APP-013` (native poster sharing).

The protocol itself is frozen in [`webview-bridge.md`](./webview-bridge.md).
That document is the contract and was **not** modified. Its status banner and
the "What the website must implement" handoff section describe the state before
this work; the record below is the current website-side status.

No incompatibility was found between the documented contract and the current
website architecture. One ambiguity is noted in "Contract interpretation".

## Files

Added:

| File | Role |
| --- | --- |
| `lib/webview-bridge.ts` | Transport, envelope/payload validation, overlay registry, poster encoding. No React, no `eval`. |
| `lib/use-webview-overlay.ts` | Tiny React hook that registers an open overlay and its close callback. |
| `tests/webview-bridge.test.ts` | Protocol, validation, encoding, and security-surface tests. |
| `tests/webview-overlay.test.ts` | Overlay stack behavior plus static wiring checks. |

Changed (app-wide navigation/back and the two poster flows only):

| File | Change |
| --- | --- |
| `components/person-modal.tsx` | Registers while mounted. |
| `components/timeline-event-modal.tsx` | Registers while mounted. |
| `components/site-navigation.tsx` | Registers while `openMenu` is open; also installs the bridge listener site-wide. |
| `components/ranking-board.tsx` | Registers the tier picker and the share-preview dialog; prefers `share-poster` for sharing. |
| `components/shanghai-prediction-summary.tsx` | Prefers `share-poster` for the summary poster. |

## APP-019 — overlay state for Android back

### Integrated overlays

These are exactly the components named in the task scope. Each was already a
React-state overlay that closed on `Escape`:

| Overlay | Open state | Close callback |
| --- | --- | --- |
| `person-modal.tsx` | mounted (`true`) | `onClose` |
| `timeline-event-modal.tsx` | mounted (`true`) | `onClose` |
| `site-navigation.tsx` | `openMenu !== null` | `setOpenMenu(null)` |
| `ranking-board.tsx` tier picker | `rankPickerId !== null` | `setRankPickerId(null)` |
| `ranking-board.tsx` share preview | `sharePreview !== null` | `closeSharePreview` |

`ranking-board.tsx` contributes two overlays because the tier picker and the
share-preview dialog are independent React-state dialogs. The share preview
registers after the tier picker, so it is closed first when both were open.

### Behavior

1. Any supported overlay opening pushes `overlay-state { open: true }` once; the
   first close pushes `overlay-state { open: false }` only when the last overlay
   is gone, so the pushed boolean always matches "is any supported overlay open".
2. The native `close-overlay` message calls the topmost registered close
   callback directly. It does **not** synthesize `Escape`/`KeyboardEvent` and
   does **not** create or consume browser-history entries.
3. `request-overlay-state` is answered with the current boolean, even when the
   value has not changed since the last push.
4. `close-overlay` with nothing open answers with an explicit
   `overlay-state { open: false }`.
5. Registration order is stacking order (most recently opened closes first).
   If a lower overlay remains after `close-overlay`, the page pushes the actual
   remaining state instead of falsely reporting `false`.

The single `niu123:bridge` listener is installed on mount by the hook that
`site-navigation.tsx` calls. Because `SiteNavigation` is mounted by the root
layout (`app/layout.tsx` → `components/site-header.tsx`), the listener exists on
every page, including before any overlay is opened.

### Not integrated (out of scope)

`components/game-share-dialog.tsx` (used by `bracket-game.tsx` and
`blind-ranking-game.tsx`) is a modal dialog but was not in the documented
overlay scope, so it was left byte-for-byte unchanged. It can be added later by
calling `useWebviewOverlay(poster !== null, onClose)`.

## APP-013 — poster sharing

### Integrated poster flows

| Flow | Poster source | Native path |
| --- | --- | --- |
| `ranking-board.tsx` "分享榜单" | `generateRankingPoster()` → PNG `Blob` | `sharePosterBlob()` on the share button when `isWebviewBridgeAvailable()` |
| `shanghai-prediction-summary.tsx` "分享 / 保存汇总图" | canvas → PNG `Blob` | `sharePosterBlob()` before the browser path |

Encoding and limits:

- The already-generated `Blob` is converted with
  `FileReader.readAsDataURL()`; the poster is not redrawn for the normal case.
- Media type is limited to `image/png` / `image/jpeg`, standard base64 only.
- The 4 MiB decoded limit is unchanged and enforced on the decoded body length.
- If a PNG exceeds 4 MiB, a narrow JPEG recompression fallback re-encodes the
  same image through the contract's second accepted media type (qualities
  `0.85 → 0.7 → 0.55 → 0.4`). The image is not resized or redrawn.
- If the fallback still cannot satisfy the contract, `sharePosterBlob()` returns
  `{ ok: false }` and **nothing is posted**; the caller keeps the existing
  browser behavior.
- `fileName` is sent only as the documented hint; the app still derives the real
  name. No filesystem path is exposed by the website, and the site does not read
  any path from the user.
- No photo-library permission, no save-to-gallery call, and no change to
  upload/file permissions.

### Normal-browser behavior preserved

The bridge branch is guarded by `isWebviewBridgeAvailable()`, which is false
without `window.ReactNativeWebView`. In a normal browser:

- `ranking-board.tsx` keeps `navigator.share` → `copyRankingPoster` → download.
- `shanghai-prediction-summary.tsx` keeps `navigator.share` (when
  `supportsNativeFileShare`) → object-URL download / insecure-LAN preview.

`share-text` is implemented as a validated adapter function for the documented
protocol, but no page-level text-share control exists in the site today, so
nothing calls it yet. Its URL is restricted to same-origin or `https://niu123.net`.

## Contract interpretation

`docs/app/webview-bridge.md` describes the page check in §1/§7 as "validate `v`,
dispatch on `type`", while §2 says an envelope requires `id` and `payload`. For
native → page control messages (`request-overlay-state`, `close-overlay`) the
website accepts an omitted `id`/`payload`, rejects any extra envelope key,
requires the integer `v === 1`, and requires `type` to be one of the two
documented outbound types. This is a strict subset of the allowed inputs and
does not widen the protocol. Page → native messages always emit the full closed
`{ v, id, type, payload }` envelope with a fresh, pattern-valid `id`.

## Security constraints honored

- No authentication, cookie, Origin/CORS, database, deployment, or credential
  changes.
- The bridge module contains no `eval`, no `new Function`, and no generic
  "call native" message; the type set is closed and payloads are shape-checked.
- The module reads no `document.cookie`, `localStorage`, `sessionStorage`,
  `navigator.clipboard`, or `credentials`, and logs neither message content nor
  rejection details.
- No `Escape` synthesis and no fake history entries.

## Verification

Run from this worktree:

```bash
npm run typecheck                                        # tsc --noEmit: passed
npm test                                                 # vitest run: 39 files, 267 passed / 1 skipped
npm run lint                                             # eslint .: passed
ALLOW_MISSING_AUDIO_FILES=true node scripts/verify-content.mjs   # passed
git diff --check                                         # passed
```

`npm test` includes the four embedded-PostgreSQL integration suites; they ran
and passed. The new focused tests are `tests/webview-bridge.test.ts` (17 tests)
and `tests/webview-overlay.test.ts` (10 tests).

### Not verified

As noted in the protocol's "Not verified" section, no device or emulator is
available, so no end-to-end Android back / share-sheet round trip was performed.
The website half is covered by unit tests against a stubbed
`window.ReactNativeWebView`, and the normal-browser paths are unchanged.
