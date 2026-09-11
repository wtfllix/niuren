# WebView bridge protocol (APP-019)

Task: `APP-019` — Add typed and redacted WebView bridge

Status: **native half implemented; website half NOT implemented**

The website side of this protocol has not been written. The website repository is
outside this agent's writable workspace (`BLOCKER-009`), so this document is the
handoff contract: it specifies exactly what the trusted site must do, and the
mobile side already enforces every rule below.

---

## 1. Transport

| Direction | Mechanism |
| --- | --- |
| page → native | `window.ReactNativeWebView.postMessage(<json string>)` |
| native → page | native dispatches a `CustomEvent` named `niu123:bridge` on `window`; `event.detail` is a JSON **string** to `JSON.parse` |

The page listens like this:

```js
window.addEventListener('niu123:bridge', (event) => {
  let message;
  try {
    message = JSON.parse(event.detail);
  } catch {
    return; // ignore anything that is not our envelope
  }
  if (message.v !== 1) return;
  // handle message.type
});
```

Native code only ever dispatches through a fixed template that embeds the
envelope as a JSON string literal — there is no `eval`, no `Function`, and no
page-controlled code construction.

---

## 2. Envelope

```json
{ "v": 1, "id": "<request id>", "type": "<message type>", "payload": { } }
```

| Field | Rule |
| --- | --- |
| `v` | must be the integer `1` |
| `id` | `^[A-Za-z0-9_-]{1,64}$` |
| `type` | must be one of the closed set below |
| `payload` | validated exactly per type; unknown keys are refused |

Envelope keys are a closed set: `v`, `id`, `type`, `payload`. Any other key
rejects the message. `v`, `id` and `type` are required; `payload` is required by
every message type currently defined.

---

## 3. Inbound messages (page → native)

### `overlay-state`

Tells the app whether a web overlay (navigation menu, modal, dialog) is open.
This is what lets Android hardware back close an overlay before navigating.

```json
{ "v": 1, "id": "p-1", "type": "overlay-state", "payload": { "open": true } }
```

- payload keys: exactly `open`, a boolean.
- The page must push this **whenever the state changes**, not only on request:
  the app caches it and reads it synchronously during a back press.
- The app resets its cached value on every page load, since a fresh document has
  no overlays.

### `share-text`

Asks the app to open the native share sheet for a page URL.

```json
{ "v": 1, "id": "p-2", "type": "share-text",
  "payload": { "url": "https://niu123.net/people", "title": "People" } }
```

- `url`: required, non-empty, at most 2048 characters.
- `title`: optional, at most 200 characters.

The app re-validates the URL with the same policy that governs navigation, and
applies the same credential redaction as its own share button. A URL that is not
a trusted in-app page, or that carries a credential-shaped query parameter,
produces no share sheet. The page cannot use this to make the app share
arbitrary content.

### `share-poster`

Asks the app to share a page-generated poster image through the native share
sheet (APP-013).

```json
{ "v": 1, "id": "p-3", "type": "share-poster",
  "payload": {
    "dataUrl": "data:image/png;base64,iVBORw0KGgo...",
    "fileName": "shanghai-2026",
    "title": "2026 上海冠军赛小组赛竞猜"
  } }
```

- `dataUrl`: required. Must be a base64 `data:` URL whose media type is
  `image/png` or `image/jpeg`. No other media type is accepted, whitespace is not
  tolerated, and the URL-safe base64 alphabet is refused.
- `fileName`: optional hint, at most 200 characters. It is a **hint only** — see
  below.
- `title`: optional, at most 200 characters, used as the sheet's title.

Limits and handling:

| Aspect | Rule |
| --- | --- |
| Accepted media types | `image/png`, `image/jpeg` |
| Largest decoded poster | 4 MiB |
| File name | **derived, never used as supplied** |
| Written to | the app's own cache directory, `niu123-posters/` |
| Cleanup | posters from earlier shares are removed at the start of the next share |

The app validates the poster fully **before** anything touches the filesystem, so
anything that reaches the file-write step is already safe. The media type is an
allowlist, the decoded size is computed from the body, and the file name is
derived: only the last path component of the hint survives, characters outside
`[A-Za-z0-9._-]` become dashes, leading dots and dashes are stripped, the length
is capped, and the extension always comes from the validated media type. A hint
of `../../etc/passwd` therefore becomes `passwd.png`. A path cannot be traversed
and a name cannot claim a type other than its bytes.

The shared file is deliberately **not** deleted once the sheet resolves, because
on Android the receiving app may still read it through a content URI. Only the
previous share's file is removed, on the next share, so at most one poster
accumulates — in a cache directory the system may reclaim.

Saving directly to the photo library is **not** implemented: it needs
photo-library permissions, which are a human gate. The share sheet already offers
the user a save destination on both platforms.

---

## 4. Outbound messages (native → page)

| Type | Payload | Meaning |
| --- | --- | --- |
| `request-overlay-state` | none | asks the page to push its current `overlay-state` |
| `close-overlay` | none | asks the page to close the open overlay; the page should then push `overlay-state { open: false }` |

---

## 5. Validation order and rejection codes

The app validates in this order and stops at the first failure. The source origin
is checked **first**, so an untrusted document never reaches any schema work.

| Order | Check | Rejection code |
| --- | --- | --- |
| 1 | source document is a trusted in-app page with a usable host | `untrusted-origin` |
| 2 | message is a string, and within the absolute size cap | `not-json` / `too-large` |
| 3 | parses as JSON and is an object | `not-json` / `malformed-envelope` |
| 4 | envelope keys are exactly the closed set, with `v`, `id`, `type` present | `malformed-envelope` |
| 5 | `v` is the integer 1 | `malformed-envelope` / `unsupported-version` |
| 6 | `id` matches the pattern | `invalid-id` |
| 7 | a non-poster type is within the 8192-unit control limit | `too-large` |
| 8 | `type` is a known type | `unknown-type` |
| 9 | payload matches the type exactly | `invalid-payload` |

Two size caps exist, and the order matters. The pre-parse check uses the
**absolute** cap (the poster cap, roughly 5.6 million UTF-16 code units), because
a poster legitimately carries image bytes and the type is not known until the
message has been parsed. Once the type is known, every non-poster type is
re-checked against the much smaller 8192-unit control limit. Only the trusted
site can send at all, so the residual cost is a bounded parse of a multi-megabyte
message from our own page.

A missing source URL fails closed as `untrusted-origin`; a non-string `id` or
`type`, or a non-integer `v`, is a `malformed-envelope` rather than a
type-specific error.

---

## 6. Security properties the mobile side enforces

- **Untrusted pages never get bridge privileges.** External URLs never load in
  the privileged WebView at all (APP-007), and every message is rejected unless
  the reporting document is a trusted in-app page.
- **Closed API surface.** Two inbound types. There is no generic "call native"
  message, no Cookie access, and no way to reach a native API that is not listed
  here.
- **Bounded work.** The size limit is applied before parsing.
- **No `eval`.** Native-to-page delivery uses a fixed template with a
  JSON-escaped literal.
- **Redacted logging.** A rejection records only its code and a timestamp; the
  message content is never stored, logged, or displayed. Diagnostics shows the
  protocol version and the last rejection code — nothing else.
- **No amplification.** `overlay-state` updates a ref, not React state, so it
  cannot cause re-renders; a repeated rejection with the same code reuses the
  previous record rather than re-rendering.

---

## 7. What the website must implement (handoff)

1. A small adapter listening on `niu123:bridge` that validates `v`, dispatches on
   `type`, and replies to `request-overlay-state` by pushing `overlay-state`.
2. Push `overlay-state { open }` whenever a menu, modal, or dialog opens or
   closes. The components that need this are the ones already closing on
   `Escape`: `person-modal.tsx`, `timeline-event-modal.tsx`, `ranking-board.tsx`,
   `site-navigation.tsx`.
3. On `close-overlay`, close the open overlay and push
   `overlay-state { open: false }`.
4. Post `share-text` from any page-level share control that wants the native
   sheet. The site's existing `navigator.share` calls (poster sharing in
   `shanghai-prediction-summary.tsx` and `ranking-board.tsx`) cannot work in a
   WebView, so replace them with `share-poster`: render the poster to a canvas,
   call `canvas.toDataURL('image/png')` (or `'image/jpeg'`, which is smaller for
   photographic posters), and post the result. Keep the decoded image under
   4 MiB, preferring JPEG when a poster is large.
5. Nothing in the adapter may read auth Cookies, tokens, or account data — the
   bridge is not a diagnostics or account channel.

---

## 8. Not verified

No device or emulator is available (`BLOCKER-010`), so no end-to-end bridge
round trip has been exercised. The native validation rules are covered by unit
tests, including malformed, oversized, unknown-type, and untrusted-origin cases.
