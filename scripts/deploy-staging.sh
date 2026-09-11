#!/usr/bin/env bash
#
# Staging-only deployment for https://app-staging.niu123.net
#
# Run this ON THE STAGING HOST, from the staging checkout directory:
#
#   cd /opt/niuren-staging
#   ./scripts/deploy-staging.sh
#
# It is intentionally NOT a remote/SSH deploy script and it deliberately does
# not share any code or backup/restore logic with the production remote release
# script.
#
# Hard guarantees:
#   - every Docker command is pinned to `--project-name niuren-staging` and
#     `--file docker-compose.staging.yml`, so the production `niuren` project,
#     containers, volumes and network are never touched
#   - it never pushes Git, never SSHes anywhere, never runs production backups
#     or restores, and never runs a destructive volume command
#   - migrations are applied only to the `staging-db` service

set -Eeuo pipefail

readonly STAGING_PROJECT="niuren-staging"
readonly STAGING_COMPOSE_FILE="docker-compose.staging.yml"
readonly STAGING_ENV_FILE=".env.staging"
readonly STAGING_APP_URL="https://app-staging.niu123.net"
readonly STAGING_WEB_SERVICE="staging-web"
readonly STAGING_DB_SERVICE="staging-db"
readonly STAGING_DB_USER="niuren_staging"
readonly STAGING_DB_NAME="niuren_staging"
readonly STAGING_VOLUME_KEY="staging-postgres-data"

root_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root_dir"

log() { printf '[staging] %s\n' "$*"; }
fail() { printf '[staging] ERROR: %s\n' "$*" >&2; exit 1; }

compose() {
  docker compose \
    --project-name "$STAGING_PROJECT" \
    --env-file "$STAGING_ENV_FILE" \
    --file "$STAGING_COMPOSE_FILE" \
    "$@"
}

printf '=====================================================================\n'
printf ' niu123 STAGING deployment (isolated)\n'
printf ' compose project : %s\n' "$STAGING_PROJECT"
printf ' app             : %s\n' "$STAGING_APP_URL"
printf ' production      : NOT touched (project "niuren" / niu123.net)\n'
printf '=====================================================================\n'

log "[0/6] 预检"
for command in docker curl flock; do
  command -v "$command" >/dev/null 2>&1 || fail "缺少命令：$command"
done
docker compose version >/dev/null 2>&1 || fail "docker compose 插件不可用。"
[[ -f "$STAGING_COMPOSE_FILE" ]] || fail "未找到 $STAGING_COMPOSE_FILE（请在 staging 检出目录运行）。"
[[ -f "$STAGING_ENV_FILE" ]] || fail "未找到 $STAGING_ENV_FILE，请从 .env.staging.example 复制并填写。"

grep -Eq '^STAGING_ENVIRONMENT=niuren-staging[[:space:]]*$' "$STAGING_ENV_FILE" \
  || fail "$STAGING_ENV_FILE 缺少 STAGING_ENVIRONMENT=niuren-staging 标记。"
grep -Eq '^NEXT_PUBLIC_SITE_URL=https://app-staging\.niu123\.net/?[[:space:]]*$' "$STAGING_ENV_FILE" \
  || fail "NEXT_PUBLIC_SITE_URL 必须指向 https://app-staging.niu123.net。"
grep -Eq '^BETTER_AUTH_URL=https://app-staging\.niu123\.net/?[[:space:]]*$' "$STAGING_ENV_FILE" \
  || fail "BETTER_AUTH_URL 必须指向 https://app-staging.niu123.net。"
if grep -Eq '^DATABASE_URL=' "$STAGING_ENV_FILE"; then
  fail "$STAGING_ENV_FILE 不得定义 DATABASE_URL；staging 连接串由 staging Compose 构建。"
fi

staging_web_port="$(sed -n 's/^STAGING_WEB_PORT=//p' "$STAGING_ENV_FILE" | tail -n 1 | tr -d '[:space:]')"
staging_web_port="${staging_web_port:-3101}"
[[ "$staging_web_port" =~ ^[0-9]{2,5}$ ]] || fail "STAGING_WEB_PORT 必须是端口号。"

install -d -m 755 "$root_dir/runtime"
exec 9>"$root_dir/runtime/staging-deploy.lock"
flock -n 9 || fail "已有 staging 发布正在执行，终止本次操作。"

log "[1/6] 校验 staging Compose 配置"
compose config --quiet

mapfile -t staging_services < <(compose config --services | sort)
[[ "${staging_services[*]}" == "staging-db staging-web" ]] \
  || fail "staging Compose 服务集合异常：${staging_services[*]}"
mapfile -t staging_volumes < <(compose config --volumes | sort)
for volume in "${staging_volumes[@]}"; do
  [[ "$volume" == "$STAGING_VOLUME_KEY" ]] || fail "staging Compose 出现非 staging 卷：$volume"
done
if compose config | grep -Eq 'ghcr\.io/wtfllix/niuren'; then
  fail "staging Compose 引用了生产镜像仓库，拒绝继续。"
fi

log "[2/6] 构建 staging Web 镜像（本地源码构建，不拉取生产镜像）"
compose build "$STAGING_WEB_SERVICE"

log "[3/6] 启动 staging 数据库"
compose up -d "$STAGING_DB_SERVICE"

log "[4/6] 等待 staging 数据库就绪"
database_ready="false"
for _ in $(seq 1 40); do
  container_id="$(compose ps -q "$STAGING_DB_SERVICE")"
  if [[ -n "$container_id" ]]; then
    container_health="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$container_id" 2>/dev/null || true)"
    if [[ "$container_health" == "healthy" ]]; then
      database_ready="true"
      break
    fi
  fi
  sleep 3
done
if [[ "$database_ready" != "true" ]]; then
  compose logs --tail=100 "$STAGING_DB_SERVICE" >&2 || true
  fail "staging 数据库未就绪。"
fi

log "[5/6] 对 staging 数据库执行迁移（不使用生产快照）"
shopt -s nullglob
migration_files=(deploy/postgres/*.sql)
shopt -u nullglob
[[ ${#migration_files[@]} -gt 0 ]] || fail "未找到 deploy/postgres/*.sql 迁移文件。"
for migration in "${migration_files[@]}"; do
  log "  应用 $migration"
  compose exec -T "$STAGING_DB_SERVICE" \
    psql --single-transaction -v ON_ERROR_STOP=1 -U "$STAGING_DB_USER" -d "$STAGING_DB_NAME" < "$migration"
done

log "[6/6] 启动 staging Web 并检查健康"
compose up -d "$STAGING_WEB_SERVICE"
health_url="http://127.0.0.1:${staging_web_port}/health"
web_healthy="false"
for _ in $(seq 1 40); do
  if curl --fail --silent --show-error --max-time 5 "$health_url" >/dev/null 2>&1; then
    web_healthy="true"
    break
  fi
  sleep 3
done
if [[ "$web_healthy" != "true" ]]; then
  compose logs --tail=150 "$STAGING_WEB_SERVICE" >&2 || true
  fail "staging 健康检查失败：$health_url"
fi
if ! curl --fail --silent --max-time 5 "$health_url" | grep -q '"status":"ok"'; then
  fail "staging /health 未返回 status=ok，请检查运行时配置。"
fi

compose ps
log "staging 部署完成：$STAGING_APP_URL"
log "只影响 Compose 项目 $STAGING_PROJECT；生产项目 niuren 未被触碰。"
