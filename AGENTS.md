# Repository workflow

## Release and deployment

When the user asks to publish or deploy this project, read and follow `DEPLOYMENT.md` section “0. 日常快速发布”. Do not rediscover the VPS or reconstruct the release procedure.

- The private SSH target is stored locally in `.deploy-target`; never commit or print its value in public documentation.
- Commit the intended release first, then run `./scripts/deploy-remote.sh`.
- The script owns release checks, pushing `main`, waiting for GitHub Actions/GHCR, incremental audio sync, exact-SHA VPS deployment, rollback, and health checks.
- Do not delete VPS audio during the pre-deploy sync. Keep the current and previous Web images available for rollback when cleaning disk space.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
