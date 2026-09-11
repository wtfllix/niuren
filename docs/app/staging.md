# Isolated staging deployment

Target: **https://app-staging.niu123.net** → isolated Next.js staging stack on
the VPS, published only on `127.0.0.1:3101` behind Nginx.

This document describes preparation that is deliberately separate from the
production deployment in `DEPLOYMENT.md` and `scripts/deploy-remote.sh`.
Nothing here deploys by itself. The staging script is not a remote script and
never touches production.

## 1. Isolation model

| Concern | Production | Staging |
| --- | --- | --- |
| Compose project | default (`niuren`) | `niuren-staging` (pinned) |
| Compose file | `compose.yaml` | `docker-compose.staging.yml` |
| Env file | `.env` | `.env.staging` |
| Web image | `ghcr.io/wtfllix/niuren:*` (pulled) | `niuren-staging-web:local` (built from this checkout) |
| Web service | `web` (`127.0.0.1:3000`) | `staging-web` (`127.0.0.1:3101`) |
| Database service | `db` | `staging-db` (no published port) |
| Database / user | `niuren` / `niuren` | `niuren_staging` / `niuren_staging` |
| Volume | `niuren_rating-data` | `niuren-staging-postgres-data` |
| Network | project default | `niuren-staging-internal` |
| Site URL | `https://niu123.net` | `https://app-staging.niu123.net` |
| Deploy script | `scripts/deploy-remote.sh` | `scripts/deploy-staging.sh` |

`docker-compose.staging.yml` sets `name: niuren-staging`, builds the staging
image locally with `NEXT_PUBLIC_SITE_URL=https://app-staging.niu123.net`, and
never references the production image, database, volume, or network.
`scripts/deploy-staging.sh` always passes `--project-name niuren-staging
--env-file .env.staging --file docker-compose.staging.yml`, then verifies that
the resolved services are exactly `staging-db`/`staging-web`, that the only
volume is `staging-postgres-data`, and that the production image is not
referenced.

## 2. Files

| File | Purpose |
| --- | --- |
| `docker-compose.staging.yml` | Isolated staging Compose project. |
| `.env.staging.example` | Placeholder-only template for `.env.staging` (committed). |
| `scripts/deploy-staging.sh` | Staging-only deploy: build, start, migrate, health check. |
| `deploy/nginx/niuren-staging.conf.example` | Example Nginx vhost for staging. |
| `docs/app/staging.md` | This document. |

`.env.staging` itself is Git-ignored (`.gitignore` keeps only the `.example`
files tracked). Never commit real staging credentials.

## 3. DNS requirement (human action)

In Cloudflare DNS for `niu123.net`:

- Add `app-staging` → the VPS public IP (A, or AAAA for IPv6), **proxied** (orange cloud).
- SSL/TLS mode: **Full (strict)**, matching production conventions.
- Issue a Cloudflare Origin Certificate valid for `app-staging.niu123.net` and install it at the paths used by the staging vhost.

Do not point staging at the production origin hostname in a way that reuses the
production certificate; the staging vhost expects its own certificate paths.

Optionally protect `https://app-staging.niu123.net` with Cloudflare Access while
it is a test environment.

## 4. Nginx (human action)

Use `deploy/nginx/niuren-staging.conf.example` as the example. It listens on
`app-staging.niu123.net`, proxies to `127.0.0.1:3101`, and reuses the existing
shared rate-limit zones and Cloudflare real-IP snippet.

```bash
sudo cp deploy/nginx/niuren-staging.conf.example /etc/nginx/sites-available/niuren-staging.conf
sudo ln -s /etc/nginx/sites-available/niuren-staging.conf /etc/nginx/sites-enabled/niuren-staging.conf
sudo nginx -t          # verify before reloading
sudo systemctl reload nginx
```

Do not edit, reload, or replace the production `niuren.conf` for this. The
staging vhost is additive. The staging catch-all intentionally proxies all
methods (production restricts them per route); the application's own origin
checks, auth, and rate limits still apply. Do not copy that relaxation into
production.

## 5. Required environment variables

Copy `.env.staging.example` → `.env.staging` and replace every placeholder.

| Variable | Notes |
| --- | --- |
| `STAGING_ENVIRONMENT` | Must be `niuren-staging`; the deploy script refuses otherwise. |
| `NEXT_PUBLIC_SITE_URL` | Must be `https://app-staging.niu123.net` (baked into the image). |
| `NEXT_PUBLIC_CF_BEACON_TOKEN` | Leave empty unless staging should report analytics. |
| `NEXT_PUBLIC_CORRECTION_URL` | Optional. |
| `STAGING_WEB_PORT` | Default `3101`; keep it localhost-only. |
| `STAGING_POSTGRES_PASSWORD` | New random staging-only password (`openssl rand -hex 32`). |
| `RATING_COOKIE_SECRET` | New random staging-only secret, ≥ 32 chars. |
| `AUTH_ENABLED` | `true` to exercise real email OTP. |
| `BETTER_AUTH_URL` | Must be `https://app-staging.niu123.net`. |
| `BETTER_AUTH_SECRET` | New random staging-only secret, ≥ 32 chars, different from `RATING_COOKIE_SECRET`. |
| `TENCENT_SES_*` | Staging mail credentials/sender/template; required when `AUTH_ENABLED=true`. |
| `RATINGS_ENABLED`, `VISITOR_COUNTER_ENABLED` | Default `true`; need the database. |
| `COMMENTS_ENABLED`, `NIUREN_NOTES_ENABLED` | Default `false`; if enabled, also set the Cloudflare Access values. |
| `CF_ACCESS_TEAM_DOMAIN`, `CF_ACCESS_AUD`, `COMMENT_ADMIN_EMAILS` | Required only with comments/notes enabled. |
| `DANMU_*` | Staging defaults to `DANMU_HOT_RANKING_ENABLED=false` and no external danmu API/token, so staging does not depend on production data sources. |

`DATABASE_URL` is intentionally absent: the compose file builds
`postgresql://niuren_staging:<STAGING_POSTGRES_PASSWORD>@staging-db:5432/niuren_staging`.
The deploy script fails if `.env.staging` defines `DATABASE_URL`.

`AUTH_DEV_OTP` has no effect in staging because the container runs
`NODE_ENV=production`; real Tencent SES delivery is required.

## 6. First deployment procedure (human action)

Run on the VPS. Use a staging directory such as `/opt/niuren-staging`, never the
production `/opt/niuren`.

```bash
sudo mkdir -p /opt/niuren-staging
sudo chown "$USER":"$USER" /opt/niuren-staging
# Put the staging revision here (git clone/checkout, or rsync of the checkout).
cd /opt/niuren-staging

cp .env.staging.example .env.staging
chmod 600 .env.staging
openssl rand -hex 32   # → STAGING_POSTGRES_PASSWORD
openssl rand -hex 32   # → RATING_COOKIE_SECRET
openssl rand -hex 32   # → BETTER_AUTH_SECRET
# Edit .env.staging and fill the above plus TENCENT_SES_*.

# Optional static validation before the first run:
docker compose --project-name niuren-staging --env-file .env.staging \
  --file docker-compose.staging.yml config --quiet

# First deploy:
./scripts/deploy-staging.sh
```

The script:
1. fails fast if Docker/curl/flock are missing, the staging files are absent, or the env markers are wrong;
2. validates the Compose project and refuses any non-staging service/volume or production image reference;
3. builds `niuren-staging-web:local` from this checkout;
4. starts `staging-db` and waits for its health check;
5. applies every `deploy/postgres/*.sql` migration to the staging database only;
6. starts `staging-web` and polls `http://127.0.0.1:3101/health` until it returns `status=ok`.

It never pushes Git, never SSHes, never runs production backups/restores, and
never runs a destructive volume command.

## 7. Database migration procedure

A fresh staging volume is initialised by mounting `deploy/postgres/` into
`/docker-entrypoint-initdb.d`, then `deploy-staging.sh` re-applies all
migrations. The migration files are idempotent, so re-running is safe.

To apply a single migration manually (staging only):

```bash
cd /opt/niuren-staging
docker compose --project-name niuren-staging --env-file .env.staging \
  --file docker-compose.staging.yml \
  exec -T staging-db psql -v ON_ERROR_STOP=1 -U niuren_staging -d niuren_staging \
  < deploy/postgres/019-champions-coin-thresholds.sql
```

Never point these commands at the production `db` service or the `niuren`
database, and never import a production `pg_dump` into staging.

## 8. Rollback, recreate, and reset

The staging image is built locally as `niuren-staging-web:local`; there is no
registry tag history. Roll back by checking out the previous staging revision
and re-running the script:

```bash
cd /opt/niuren-staging
git checkout <previous-commit>
./scripts/deploy-staging.sh
```

Confirm database-schema compatibility before rolling back across a migration.
Because staging is disposable, prefer recreating over complex rollbacks.

Recreate containers while keeping data:

```bash
cd /opt/niuren-staging
docker compose --project-name niuren-staging --env-file .env.staging \
  --file docker-compose.staging.yml down
./scripts/deploy-staging.sh
```

Full staging reset (destroys **staging data only**) — documented for humans; the
deploy script intentionally does not do this:

```bash
cd /opt/niuren-staging
docker compose --project-name niuren-staging --env-file .env.staging \
  --file docker-compose.staging.yml down
# Verify the exact name first; never remove niuren_rating-data.
docker volume ls | grep '^local[[:space:]]*niuren-staging-postgres-data$'
docker volume rm niuren-staging-postgres-data
./scripts/deploy-staging.sh
```

## 9. Logs and diagnostics

Always keep the project flag so commands cannot resolve to production:

```bash
cd /opt/niuren-staging
alias staging-compose='docker compose --project-name niuren-staging --env-file .env.staging --file docker-compose.staging.yml'

staging-compose ps
staging-compose logs --tail=200 staging-web
staging-compose logs --tail=200 staging-db
docker stats --no-stream
curl --fail http://127.0.0.1:3101/health
```

Expected health body: `{"status":"ok", ...}`. A `503` with
`"configuration":"invalid"` means `.env.staging` still has missing/placeholder
values; `"database":"migration-required"` means a migration has not been applied.

## 10. Confirming staging is not connected to production

Run these checks after the first deploy:

```bash
# 1. Only staging containers exist for this project; no production containers are touched.
docker compose --project-name niuren-staging --env-file .env.staging \
  --file docker-compose.staging.yml ps

# 2. The staging web container points at staging-db / niuren_staging, not db / niuren.
docker inspect "$(docker compose --project-name niuren-staging --env-file .env.staging \
  --file docker-compose.staging.yml ps -q staging-web)" \
  --format '{{range .Config.Env}}{{println .}}{{end}}' | grep '^DATABASE_URL='

# 3. The staging volume is separate from the production volume.
docker volume ls | grep niuren

# 4. The staging database is empty of production accounts.
docker compose --project-name niuren-staging --env-file .env.staging \
  --file docker-compose.staging.yml \
  exec -T staging-db psql -U niuren_staging -d niuren_staging \
  -c "SELECT COUNT(*) AS accounts FROM auth_users;" -c "SELECT COUNT(*) AS predictions FROM group_predictions;"
# Expect 0 immediately after the first deploy.

# 5. The public entry point is staging and the app origin matches it.
curl --fail https://app-staging.niu123.net/health
```

Expected: the staging `DATABASE_URL` host is `staging-db` and the database is
`niuren_staging`; the only staging volume is `niuren-staging-postgres-data`
(production's `niuren_rating-data` is untouched); `auth_users` starts at 0.

## 11. Expo app non-production runtime configuration

The Expo/React Native shell must keep production and non-production runtime
configuration separate:

- Production build runtime base URL: `https://niu123.net` (unchanged).
- Non-production/staging build runtime base URL: `https://app-staging.niu123.net`.
- Any in-app trusted-navigation / trusted-WebView-origin allowlist must include
  `app-staging.niu123.net` **only** in non-production builds. Never add the
  staging host to a production allowlist.
- `app-staging.niu123.net` must be served over HTTPS with a valid certificate so
  the WebView bridge, Better Auth cookies, and Web Share/`share-poster` flows can
  be exercised exactly as in production.

No website code change is required for this: the site derives its own origin and
its allowed request Origin from `NEXT_PUBLIC_SITE_URL`, which is baked as
`https://app-staging.niu123.net` in the staging image.

## 12. Optional safe seed/test data

Recommended (no database writes): use the deployed staging site's own Better
Auth email OTP flow with a dedicated staging mailbox to create test accounts.
Because staging runs `NODE_ENV=production`, `AUTH_DEV_OTP` is ignored and real
mail is sent.

If SQL fixtures are needed:

- Keep fixture files **out of** `deploy/postgres/` so they never run as a
  migration, for example an untracked `deploy/staging/seed.local.sql`.
- Only insert clearly staging-marked, synthetic rows (for example nicknames
  prefixed with `staging-`).
- Never `pg_dump` production, never `pg_restore` a production snapshot, and
  never copy production accounts, sessions, verified emails, OTP rows, or
  comments into staging.
- Apply fixtures with the manual `psql` command from section 7, against
  `staging-db` only.

## 13. Authentication and security notes

- The staging architecture supports real Better Auth email OTP by setting
  `AUTH_ENABLED=true`, `BETTER_AUTH_URL=https://app-staging.niu123.net`, a
  staging-only `BETTER_AUTH_SECRET`, and staging SES credentials.
- No authentication protocol, Cookie `Secure`/`SameSite` behavior, or
  Origin/CORS rule was changed. The site already derives its allowed Origin from
  `NEXT_PUBLIC_SITE_URL` (`lib/rating-security.ts` → `lib/site.ts`), and
  `lib/runtime-config.ts` requires `BETTER_AUTH_URL` to be HTTPS and the same
  origin as `NEXT_PUBLIC_SITE_URL`. Staging satisfies both with its own env
  values, so **no application code change was necessary**.
- Staging cookies are host-scoped to `app-staging.niu123.net` and cannot be
  shared with the `niu123.net` production session.

## 14. Verification performed during preparation

Safe/static only:

- `bash -n scripts/deploy-staging.sh` — passed.
- YAML parse of `docker-compose.staging.yml` — passed.
- `git diff --check` — passed.

Not performed (environment limitation): `docker compose config` could not be
executed because Docker is not installed in the preparation environment. Run the
following on the staging host before the first deploy:

```bash
docker compose --project-name niuren-staging --env-file .env.staging \
  --file docker-compose.staging.yml config --quiet
```
