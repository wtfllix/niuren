# Repository workflow

## Release and deployment

When the user asks to publish or deploy this project, read and follow `DEPLOYMENT.md` section “0. 日常快速发布”. Do not rediscover the VPS or reconstruct the release procedure.

- The private SSH target is stored locally in `.deploy-target`; never commit or print its value in public documentation.
- Commit the intended release first, then run `./scripts/deploy-remote.sh`.
- The script owns release checks, pushing `main`, waiting for GitHub Actions/GHCR, incremental audio sync, exact-SHA VPS deployment, rollback, and health checks.
- Do not delete VPS audio during the pre-deploy sync. Keep the current and previous Web images available for rollback when cleaning disk space.

## Audio and video maintenance

Before changing audio/video uploads, references, delivery routes, or synchronization, read `docs/MEDIA_MAINTENANCE.md`. Shared OSS, edge, and video-preset configuration lives in `data/media-storage.json`.

- `content/music.json` and `content/home-moments.json` define the media inventory; local finished files are the upload source.
- Standard deployment runs `npm run media:release` before pushing: upload missing OSS objects, then verify both edges. Do not skip this gate or silently fall back to a manual upload workflow.
- Use a new filename for changed content. Never overwrite or delete historical OSS objects during routine sync; preserve rollback assets.
- OSS credentials belong only in the release computer's ignored `.env.media.local`, never in Git, public variables, the Web image, or messages.

## Repository Navigation

### Locate before search

Before changing an existing feature, decide which feature owns the behavior, then read `docs/code-map.md`. Open the mapped page/component first, follow its imports and API calls, and search only within that feature's directories when needed. Expand to `app/`, `components/`, and `lib/` only if the scoped map does not explain the behavior. Repository-wide search is a fallback, never the default discovery step.

### UI changes

For visible changes such as copy, buttons, QR codes, typography, spacing, cards, stamps, hero content, or user information:

1. Use the code map to find the owning component.
2. Open the component and locate the JSX.
3. Inspect adjacent `className` values.
4. Follow the relevant CSS/style file.

Do not begin with `find .` or broad keyword searches when the owning component is already mapped.

### Scoped search

Prefer `rg` with the smallest useful scope. Typical scopes are:

- Frontend: `rg "<term>" app components`
- API and server logic: `rg "<term>" app/api lib`
- Styles: `rg "<term>" app components --glob "*.css" --glob "*.tsx"`

Do not search `node_modules` or build output, and do not repeat broad searches for the same term without new evidence.

### Known location first

When `docs/code-map.md` records the page, component, style, API, or database owner, open those paths directly. Re-scan only when the map is stale, a file/import moved, the task crosses into an unmapped module, or the mapped relationship cannot explain the current implementation.

### Maintaining the code map

During normal development, update `docs/code-map.md` only when a stable navigation relationship changes: a major feature file changes, an important page or API is added, a component moves, ownership of CSS/API/database logic changes, or an existing map entry is wrong. Do not update it for ordinary small edits or transient implementation details.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
