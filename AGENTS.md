# Repository workflow

## Release and deployment

When the user asks to publish or deploy this project, read and follow `DEPLOYMENT.md` section “0. 日常快速发布”. Do not rediscover the VPS or reconstruct the release procedure.

- The private SSH target is stored locally in `.deploy-target`; never commit or print its value in public documentation.
- Commit the intended release first, then run `./scripts/deploy-remote.sh`.
- The script owns release checks, pushing `main`, waiting for GitHub Actions/GHCR, incremental audio sync, exact-SHA VPS deployment, rollback, and health checks.
- Do not delete VPS audio during the pre-deploy sync. Keep the current and previous Web images available for rollback when cleaning disk space.
