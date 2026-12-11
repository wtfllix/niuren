#!/usr/bin/env bash

set -Eeuo pipefail

root_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root_dir"

if git rev-parse --show-toplevel >/dev/null 2>&1; then
  git_command=(git)
else
  echo "未找到 Git 工作区。" >&2
  exit 1
fi

deploy_target="${NIUREN_DEPLOY_TARGET:-}"
if [[ -z "$deploy_target" && -r "$root_dir/.deploy-target" ]]; then
  deploy_target="$(head -n 1 "$root_dir/.deploy-target" | tr -d '[:space:]')"
fi
if [[ -z "$deploy_target" ]]; then
  echo "请设置 NIUREN_DEPLOY_TARGET，或在 .deploy-target 第一行填写 user@host。" >&2
  exit 1
fi

deploy_port="${NIUREN_SSH_PORT:-}"
if [[ -z "$deploy_port" && -r "$root_dir/.deploy-target" ]]; then
  deploy_port="$(sed -n '2p' "$root_dir/.deploy-target" | tr -d '[:space:]')"
fi
deploy_port="${deploy_port:-22}"
if [[ ! "$deploy_port" =~ ^[0-9]+$ ]] || (( deploy_port < 1 || deploy_port > 65535 )); then
  echo "SSH 端口无效：请使用 1 至 65535 的整数。" >&2
  exit 1
fi

remote_dir="${NIUREN_REMOTE_DIR:-/opt/niuren}"
site_url="${NIUREN_SITE_URL:-https://niu123.net}"
github_repo="${NIUREN_GITHUB_REPO:-wtfllix/niuren}"
web_image="${NIUREN_WEB_IMAGE:-ghcr.io/wtfllix/niuren}"
ssh_key="${NIUREN_SSH_KEY:-${HOME}/.ssh/id_ed25519}"
ssh_options=(-F /dev/null -i "$ssh_key" -o IdentitiesOnly=yes -p "$deploy_port")
rsync_ssh="ssh -F /dev/null -i $ssh_key -o IdentitiesOnly=yes -p $deploy_port"
voice_env_file="${NIUREN_VOICE_ENV_FILE:-}"
voice_release="false"
if [[ -n "$voice_env_file" ]]; then
  [[ -r "$voice_env_file" ]] || { echo "牛棚测试发布配置不可读。" >&2; exit 1; }
  python3 "$root_dir/deploy/kook/update-voice-test-env.py" "$voice_env_file"
  voice_release="true"
fi

for command in curl rsync ssh npm; do
  command -v "$command" >/dev/null || { echo "缺少命令：$command" >&2; exit 1; }
done
[[ -r "$ssh_key" ]] || { echo "SSH 私钥不可读：$ssh_key" >&2; exit 1; }

branch="$("${git_command[@]}" branch --show-current)"
[[ "$branch" == "main" ]] || { echo "当前分支是 $branch，请切换到 main 后发布。" >&2; exit 1; }
if [[ -n "$("${git_command[@]}" status --porcelain)" ]]; then
  echo "工作区还有未提交修改，请先检查并提交：" >&2
  "${git_command[@]}" status --short >&2
  exit 1
fi

echo "[1/6] 运行发行检查"
npm run verify:content
npm run lint
npm run typecheck
npm test
env NEXT_PUBLIC_SITE_URL="$site_url" BETTER_AUTH_URL="$site_url" npm run build

# Upload referenced media and verify both edges before pushing or changing production.
# A missing object, content conflict or unavailable upload credential blocks release.
npm run media:release

full_sha="$("${git_command[@]}" rev-parse HEAD)"
short_sha="$("${git_command[@]}" rev-parse --short=7 HEAD)"
[[ "$full_sha" =~ ^[0-9a-f]{40}$ && "$short_sha" =~ ^[0-9a-f]{7}$ ]] || { echo "提交 SHA 格式异常。" >&2; exit 1; }

echo "[2/6] 推送 main：$short_sha"
GIT_SSH_COMMAND="ssh -F /dev/null -i $ssh_key -o IdentitiesOnly=yes" "${git_command[@]}" push origin main

echo "[3/6] 通过 VPS 等待并拉取精确 SHA 镜像"
image_ref="${web_image}:sha-${short_sha}"
image_ready="false"
for _ in {1..20}; do
  if ssh "${ssh_options[@]}" "$deploy_target" docker pull "$image_ref"; then
    image_ready="true"
    break
  fi
  echo "  镜像尚未就绪，30 秒后重试：$image_ref"
  sleep 30
done
[[ "$image_ready" == "true" ]] || {
  echo "等待镜像超时，请检查：https://github.com/${github_repo}/actions" >&2
  exit 1
}

echo "[4/6] 同步部署文件并增量同步音乐"
rsync -avh -e "$rsync_ssh" \
  "$root_dir/compose.yaml" "$deploy_target:$remote_dir/compose.yaml"
rsync -avh -e "$rsync_ssh" \
  --exclude='community/.env.local' \
  "$root_dir/deploy/" "$deploy_target:$remote_dir/deploy/"
ssh "${ssh_options[@]}" "$deploy_target" install -d "$remote_dir/scripts/sql/event-stickers"
rsync -avh -e "$rsync_ssh" \
  "$root_dir/scripts/set-account-role.mjs" "$deploy_target:$remote_dir/scripts/set-account-role.mjs"
rsync -avh -e "$rsync_ssh" \
  "$root_dir/scripts/sql/event-stickers/" "$deploy_target:$remote_dir/scripts/sql/event-stickers/"
rsync -avh --exclude='.gitkeep' -e "$rsync_ssh" \
  "$root_dir/public/audio/" "$deploy_target:$remote_dir/public/audio/"
if [[ "$voice_release" == "true" ]]; then
  ssh "${ssh_options[@]}" "$deploy_target" install -d -m 700 "$remote_dir/runtime/voice-release"
  scp -F /dev/null -i "$ssh_key" -o IdentitiesOnly=yes -P "$deploy_port" "$voice_env_file" "$deploy_target:$remote_dir/runtime/voice-release/pending.env"
  ssh "${ssh_options[@]}" "$deploy_target" chmod 600 "$remote_dir/runtime/voice-release/pending.env"
fi

echo "[5/6] VPS 切换到 sha-$short_sha"
ssh "${ssh_options[@]}" "$deploy_target" bash -s -- "$remote_dir" "$short_sha" "$image_ref" "$voice_release" "$site_url" <<'REMOTE_SCRIPT'
set -Eeuo pipefail
remote_dir="$1"
short_sha="$2"
expected_image_ref="$3"
voice_release="$4"
site_url="$5"
cd "$remote_dir"

install -d -m 755 runtime
exec 9>runtime/deploy.lock
flock -n 9 || { echo "已有发布正在执行，终止本次远端切换。" >&2; exit 1; }

previous_tag="$(sed -n 's/^IMAGE_TAG=//p' .env | head -n 1)"
[[ -n "$previous_tag" ]] || { echo "VPS .env 缺少 IMAGE_TAG。" >&2; exit 1; }

previous_container_id="$(docker compose ps -q web)"
[[ -n "$previous_container_id" ]] || { echo "未找到发布前的 Web 容器。" >&2; exit 1; }
previous_image_ref="$(docker inspect "$previous_container_id" --format '{{.Config.Image}}')"
[[ -n "$previous_image_ref" ]] || { echo "无法确定发布前的 Web 镜像。" >&2; exit 1; }

static_copy_container=""
voice_env_backup=""
previous_voice_worker="$(docker compose --profile voice ps -q voice-worker 2>/dev/null || true)"

cleanup_static_copy_on_exit() {
  if [[ -n "$static_copy_container" ]]; then
    docker rm -f "$static_copy_container" >/dev/null 2>&1 || true
  fi
}
trap cleanup_static_copy_on_exit EXIT

copy_next_static() {
  local image_ref="$1"
  local destination="$2"
  static_copy_container="$(docker create "$image_ref")"
  [[ -n "$static_copy_container" ]] || { echo "无法为 $image_ref 创建静态资源提取容器。" >&2; exit 1; }
  docker cp "$static_copy_container:/app/.next/static/." - | tar -xf - -C "$destination"
  docker rm "$static_copy_container" >/dev/null
  static_copy_container=""
}

# 新集合先放上一版本资源，再用当前版本覆盖同名文件。Next 构建资源带 hash，
# 两个版本可以安全共存；原子切换 current 避免 Nginx 看到半成品目录。
static_root="$remote_dir/runtime/next-static"
static_release="sha-${short_sha}-$(date -u +%Y%m%dT%H%M%SZ)"
static_staging="$static_root/releases/.${static_release}.tmp"
static_destination="$static_staging/_next/static"
install -d -m 755 "$static_destination"
if [[ "$previous_image_ref" != "$expected_image_ref" ]] && docker image inspect "$previous_image_ref" >/dev/null 2>&1; then
  copy_next_static "$previous_image_ref" "$static_destination"
fi
copy_next_static "$expected_image_ref" "$static_destination"
[[ -n "$(find "$static_destination" -type f -print -quit)" ]] || { echo "提取的 Next.js 静态资源为空。" >&2; exit 1; }
mv "$static_staging" "$static_root/releases/$static_release"
ln -s "releases/$static_release" "$static_root/.current-$short_sha"
mv -Tf "$static_root/.current-$short_sha" "$static_root/current"

rollback() {
  echo "部署失败，恢复镜像标签 $previous_tag" >&2
  if [[ -n "$static_copy_container" ]]; then
    docker rm -f "$static_copy_container" >/dev/null 2>&1 || true
  fi
  if [[ -n "$voice_env_backup" && -s "$voice_env_backup" ]]; then cp -p "$voice_env_backup" .env; fi
  sed -i "s/^IMAGE_TAG=.*/IMAGE_TAG=$previous_tag/" .env
  docker compose up -d web >/dev/null 2>&1 || true
  if [[ "$voice_release" == "true" ]]; then
    if [[ -n "$previous_voice_worker" ]]; then docker compose --profile voice up -d voice-worker >/dev/null 2>&1 || true
    else docker compose --profile voice stop voice-worker >/dev/null 2>&1 || true; fi
  fi
}
rollback_on_exit() {
  status=$?
  trap - EXIT
  if (( status != 0 )); then rollback; fi
  exit "$status"
}
trap rollback_on_exit EXIT

likes_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "SELECT (to_regclass('public.niuren_note_likes') IS NOT NULL AND to_regclass('public.niuren_notes_approved_likes_idx') IS NOT NULL AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'niuren_notes' AND column_name = 'like_count'))::text" </dev/null)"
if [[ "$likes_schema_ready" != "true" && "$likes_schema_ready" != "t" ]]; then
  backup_stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  migration_backup="backups/pre-005-niuren-note-likes-${short_sha}-${backup_stamp}.dump"
  umask 077
  mkdir -p backups
  echo "数据库尚未应用 005，先备份到 $migration_backup"
  docker compose exec -T db pg_dump -U niuren -d niuren --format=custom </dev/null > "$migration_backup"
  [[ -s "$migration_backup" ]] || { echo "数据库备份为空，终止迁移。" >&2; exit 1; }
  docker compose exec -T db pg_restore --list < "$migration_backup" >/dev/null
  docker compose exec -T db psql --single-transaction -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/005-niuren-note-likes.sql
  likes_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "SELECT (to_regclass('public.niuren_note_likes') IS NOT NULL AND to_regclass('public.niuren_notes_approved_likes_idx') IS NOT NULL AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'niuren_notes' AND column_name = 'like_count'))::text" </dev/null)"
  [[ "$likes_schema_ready" == "true" || "$likes_schema_ready" == "t" ]] || { echo "005 迁移校验失败。" >&2; exit 1; }
fi

pins_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "SELECT (EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'niuren_notes' AND column_name = 'pinned_at') AND to_regclass('public.niuren_notes_approved_pinned_recent_idx') IS NOT NULL AND to_regclass('public.niuren_notes_approved_pinned_likes_idx') IS NOT NULL)::text" </dev/null)"
if [[ "$pins_schema_ready" != "true" && "$pins_schema_ready" != "t" ]]; then
  backup_stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  migration_backup="backups/pre-006-niuren-note-pins-${short_sha}-${backup_stamp}.dump"
  umask 077
  mkdir -p backups
  echo "数据库尚未应用 006，先备份到 $migration_backup"
  docker compose exec -T db pg_dump -U niuren -d niuren --format=custom </dev/null > "$migration_backup"
  [[ -s "$migration_backup" ]] || { echo "数据库备份为空，终止迁移。" >&2; exit 1; }
  docker compose exec -T db pg_restore --list < "$migration_backup" >/dev/null
  docker compose exec -T db psql --single-transaction -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/006-niuren-note-pins.sql
  pins_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "SELECT (EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'niuren_notes' AND column_name = 'pinned_at') AND to_regclass('public.niuren_notes_approved_pinned_recent_idx') IS NOT NULL AND to_regclass('public.niuren_notes_approved_pinned_likes_idx') IS NOT NULL)::text" </dev/null)"
  [[ "$pins_schema_ready" == "true" || "$pins_schema_ready" == "t" ]] || { echo "006 迁移校验失败。" >&2; exit 1; }
fi

event_comments_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "SELECT (to_regclass('public.event_comments') IS NOT NULL AND to_regclass('public.event_comments_public_idx') IS NOT NULL)::text" </dev/null)"
if [[ "$event_comments_schema_ready" != "true" && "$event_comments_schema_ready" != "t" ]]; then
  backup_stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  migration_backup="backups/pre-007-event-comments-${short_sha}-${backup_stamp}.dump"
  umask 077
  mkdir -p backups
  echo "数据库尚未应用 007，先备份到 $migration_backup"
  docker compose exec -T db pg_dump -U niuren -d niuren --format=custom </dev/null > "$migration_backup"
  [[ -s "$migration_backup" ]] || { echo "数据库备份为空，终止迁移。" >&2; exit 1; }
  docker compose exec -T db pg_restore --list < "$migration_backup" >/dev/null
  docker compose exec -T db psql --single-transaction -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/007-event-comments.sql
  event_comments_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "SELECT (to_regclass('public.event_comments') IS NOT NULL AND to_regclass('public.event_comments_public_idx') IS NOT NULL)::text" </dev/null)"
  [[ "$event_comments_schema_ready" == "true" || "$event_comments_schema_ready" == "t" ]] || { echo "007 迁移校验失败。" >&2; exit 1; }
fi

event_ratings_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "SELECT (to_regclass('public.event_ratings') IS NOT NULL AND to_regclass('public.event_rating_aggregates') IS NOT NULL AND to_regclass('public.event_ratings_event_updated_idx') IS NOT NULL)::text" </dev/null)"
if [[ "$event_ratings_schema_ready" != "true" && "$event_ratings_schema_ready" != "t" ]]; then
  backup_stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  migration_backup="backups/pre-008-event-ratings-${short_sha}-${backup_stamp}.dump"
  umask 077
  mkdir -p backups
  echo "数据库尚未应用 008，先备份到 $migration_backup"
  docker compose exec -T db pg_dump -U niuren -d niuren --format=custom </dev/null > "$migration_backup"
  [[ -s "$migration_backup" ]] || { echo "数据库备份为空，终止迁移。" >&2; exit 1; }
  docker compose exec -T db pg_restore --list < "$migration_backup" >/dev/null
  docker compose exec -T db psql --single-transaction -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/008-event-ratings.sql
  event_ratings_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "SELECT (to_regclass('public.event_ratings') IS NOT NULL AND to_regclass('public.event_rating_aggregates') IS NOT NULL AND to_regclass('public.event_ratings_event_updated_idx') IS NOT NULL)::text" </dev/null)"
  [[ "$event_ratings_schema_ready" == "true" || "$event_ratings_schema_ready" == "t" ]] || { echo "008 迁移校验失败。" >&2; exit 1; }
fi

danmu_hot_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "SELECT (to_regclass('public.danmu_hot_items') IS NOT NULL AND to_regclass('public.danmu_hot_variants') IS NOT NULL AND to_regclass('public.danmu_hot_daily_counts') IS NOT NULL AND to_regclass('public.danmu_hot_likes') IS NOT NULL AND to_regclass('public.danmu_hot_favorites') IS NOT NULL)::text" </dev/null)"
if [[ "$danmu_hot_schema_ready" != "true" && "$danmu_hot_schema_ready" != "t" ]]; then
  backup_stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  migration_backup="backups/pre-009-danmu-hot-ranking-${short_sha}-${backup_stamp}.dump"
  umask 077
  mkdir -p backups
  echo "数据库尚未应用 009，先备份到 $migration_backup"
  docker compose exec -T db pg_dump -U niuren -d niuren --format=custom </dev/null > "$migration_backup"
  [[ -s "$migration_backup" ]] || { echo "数据库备份为空，终止迁移。" >&2; exit 1; }
  docker compose exec -T db pg_restore --list < "$migration_backup" >/dev/null
  docker compose exec -T db psql --single-transaction -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/009-danmu-hot-ranking.sql
  danmu_hot_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "SELECT (to_regclass('public.danmu_hot_items') IS NOT NULL AND to_regclass('public.danmu_hot_variants') IS NOT NULL AND to_regclass('public.danmu_hot_daily_counts') IS NOT NULL AND to_regclass('public.danmu_hot_likes') IS NOT NULL AND to_regclass('public.danmu_hot_favorites') IS NOT NULL)::text" </dev/null)"
  [[ "$danmu_hot_schema_ready" == "true" || "$danmu_hot_schema_ready" == "t" ]] || { echo "009 迁移校验失败。" >&2; exit 1; }
fi

danmu_hot_session_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "SELECT (to_regclass('public.danmu_hot_session_counts') IS NOT NULL AND to_regclass('public.danmu_hot_session_started_count_idx') IS NOT NULL AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'danmu_hot_session_counts' AND column_name = 'is_legacy_daily'))::text" </dev/null)"
if [[ "$danmu_hot_session_schema_ready" != "true" && "$danmu_hot_session_schema_ready" != "t" ]]; then
  backup_stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  migration_backup="backups/pre-010-danmu-hot-session-counts-${short_sha}-${backup_stamp}.dump"
  umask 077
  mkdir -p backups
  echo "数据库尚未应用 010，先备份到 $migration_backup"
  docker compose exec -T db pg_dump -U niuren -d niuren --format=custom </dev/null > "$migration_backup"
  [[ -s "$migration_backup" ]] || { echo "数据库备份为空，终止迁移。" >&2; exit 1; }
  docker compose exec -T db pg_restore --list < "$migration_backup" >/dev/null
  docker compose exec -T db psql --single-transaction -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/010-danmu-hot-session-counts.sql
  danmu_hot_session_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "SELECT (to_regclass('public.danmu_hot_session_counts') IS NOT NULL AND to_regclass('public.danmu_hot_session_started_count_idx') IS NOT NULL AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'danmu_hot_session_counts' AND column_name = 'is_legacy_daily'))::text" </dev/null)"
  [[ "$danmu_hot_session_schema_ready" == "true" || "$danmu_hot_session_schema_ready" == "t" ]] || { echo "010 迁移校验失败。" >&2; exit 1; }
fi

users_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "SELECT (to_regclass('public.auth_users') IS NOT NULL AND to_regclass('public.auth_sessions') IS NOT NULL AND to_regclass('public.auth_accounts') IS NOT NULL AND to_regclass('public.auth_verifications') IS NOT NULL AND to_regclass('public.auth_rate_limits') IS NOT NULL AND to_regclass('public.auth_request_limits') IS NOT NULL AND to_regclass('public.auth_identity_ids') IS NOT NULL AND to_regclass('public.interaction_identities') IS NOT NULL AND to_regclass('public.auth_pending_imports') IS NOT NULL AND to_regclass('public.auth_audit_events') IS NOT NULL AND EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='auth_user_interaction' AND NOT tgisinternal))::text" </dev/null)"
if [[ "$users_schema_ready" != "true" && "$users_schema_ready" != "t" ]]; then
  backup_stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  migration_backup="backups/pre-011-users-${short_sha}-${backup_stamp}.dump"
  umask 077
  mkdir -p backups
  echo "数据库尚未应用 011，先备份到 $migration_backup"
  docker compose exec -T db pg_dump -U niuren -d niuren --format=custom </dev/null > "$migration_backup"
  [[ -s "$migration_backup" ]] || { echo "数据库备份为空，终止迁移。" >&2; exit 1; }
  docker compose exec -T db pg_restore --list < "$migration_backup" >/dev/null
  docker compose exec -T db psql --single-transaction -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/011-users.sql
fi

danmu_hot_window_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "SELECT (to_regclass('public.danmu_hot_window_counts') IS NOT NULL AND to_regclass('public.danmu_hot_window_date_idx') IS NOT NULL)::text" </dev/null)"
if [[ "$danmu_hot_window_schema_ready" != "true" && "$danmu_hot_window_schema_ready" != "t" ]]; then
  backup_stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  migration_backup="backups/pre-012-danmu-hot-windows-${short_sha}-${backup_stamp}.dump"
  umask 077
  mkdir -p backups
  echo "数据库尚未应用 012，先备份到 $migration_backup"
  docker compose exec -T db pg_dump -U niuren -d niuren --format=custom </dev/null > "$migration_backup"
  [[ -s "$migration_backup" ]] || { echo "数据库备份为空，终止迁移。" >&2; exit 1; }
  docker compose exec -T db pg_restore --list < "$migration_backup" >/dev/null
  docker compose exec -T db psql --single-transaction -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/012-danmu-hot-windows.sql
  danmu_hot_window_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "SELECT (to_regclass('public.danmu_hot_window_counts') IS NOT NULL AND to_regclass('public.danmu_hot_window_date_idx') IS NOT NULL)::text" </dev/null)"
  [[ "$danmu_hot_window_schema_ready" == "true" || "$danmu_hot_window_schema_ready" == "t" ]] || { echo "012 迁移校验失败。" >&2; exit 1; }
fi

account_numbers_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "SELECT (to_regclass('public.auth_public_number_seq') IS NOT NULL AND to_regclass('public.auth_users_public_number_idx') IS NOT NULL AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'auth_users' AND column_name = 'public_number') AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'auth_users' AND column_name = 'public_number_revealed_at') AND EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='auth_user_public_number_immutable' AND NOT tgisinternal))::text" </dev/null)"
if [[ "$account_numbers_schema_ready" != "true" && "$account_numbers_schema_ready" != "t" ]]; then
  backup_stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  migration_backup="backups/pre-013-account-public-numbers-${short_sha}-${backup_stamp}.dump"
  umask 077
  mkdir -p backups
  echo "数据库尚未应用 013，先备份到 $migration_backup"
  docker compose exec -T db pg_dump -U niuren -d niuren --format=custom </dev/null > "$migration_backup"
  [[ -s "$migration_backup" ]] || { echo "数据库备份为空，终止迁移。" >&2; exit 1; }
  docker compose exec -T db pg_restore --list < "$migration_backup" >/dev/null
  docker compose exec -T db psql --single-transaction -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/013-account-public-numbers.sql
  account_numbers_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "SELECT (to_regclass('public.auth_public_number_seq') IS NOT NULL AND to_regclass('public.auth_users_public_number_idx') IS NOT NULL AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'auth_users' AND column_name = 'public_number') AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'auth_users' AND column_name = 'public_number_revealed_at') AND EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='auth_user_public_number_immutable' AND NOT tgisinternal))::text" </dev/null)"
  [[ "$account_numbers_schema_ready" == "true" || "$account_numbers_schema_ready" == "t" ]] || { echo "013 迁移校验失败。" >&2; exit 1; }
fi

champions_prediction_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "SELECT (to_regclass('public.tournaments') IS NOT NULL AND to_regclass('public.teams') IS NOT NULL AND to_regclass('public.tournament_groups') IS NOT NULL AND to_regclass('public.tournament_group_teams') IS NOT NULL AND to_regclass('public.tournament_matches') IS NOT NULL AND to_regclass('public.group_predictions') IS NOT NULL AND to_regclass('public.group_results') IS NOT NULL AND to_regclass('public.tournament_matches_tournament_time_idx') IS NOT NULL AND to_regclass('public.group_predictions_tournament_user_idx') IS NOT NULL)::text" </dev/null)"
if [[ "$champions_prediction_schema_ready" != "true" && "$champions_prediction_schema_ready" != "t" ]]; then
  backup_stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  migration_backup="backups/pre-014-champions-shanghai-predictions-${short_sha}-${backup_stamp}.dump"
  umask 077
  mkdir -p backups
  echo "数据库尚未应用 014，先备份到 $migration_backup"
  docker compose exec -T db pg_dump -U niuren -d niuren --format=custom </dev/null > "$migration_backup"
  [[ -s "$migration_backup" ]] || { echo "数据库备份为空，终止迁移。" >&2; exit 1; }
  docker compose exec -T db pg_restore --list < "$migration_backup" >/dev/null
  docker compose exec -T db psql --single-transaction -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/014-champions-shanghai-predictions.sql
  champions_prediction_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "SELECT (to_regclass('public.tournaments') IS NOT NULL AND to_regclass('public.teams') IS NOT NULL AND to_regclass('public.tournament_groups') IS NOT NULL AND to_regclass('public.tournament_group_teams') IS NOT NULL AND to_regclass('public.tournament_matches') IS NOT NULL AND to_regclass('public.group_predictions') IS NOT NULL AND to_regclass('public.group_results') IS NOT NULL AND to_regclass('public.tournament_matches_tournament_time_idx') IS NOT NULL AND to_regclass('public.group_predictions_tournament_user_idx') IS NOT NULL)::text" </dev/null)"
  [[ "$champions_prediction_schema_ready" == "true" || "$champions_prediction_schema_ready" == "t" ]] || { echo "014 迁移校验失败。" >&2; exit 1; }
fi

champions_schedule_nullable_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'tournament_matches' AND column_name = 'starts_at' AND is_nullable = 'YES')::text" </dev/null)"
if [[ "$champions_schedule_nullable_ready" != "true" && "$champions_schedule_nullable_ready" != "t" ]]; then
  backup_stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  migration_backup="backups/pre-015-tournament-match-undecided-times-${short_sha}-${backup_stamp}.dump"
  umask 077
  mkdir -p backups
  echo "数据库尚未应用 015，先备份到 $migration_backup"
  docker compose exec -T db pg_dump -U niuren -d niuren --format=custom </dev/null > "$migration_backup"
  [[ -s "$migration_backup" ]] || { echo "数据库备份为空，终止迁移。" >&2; exit 1; }
  docker compose exec -T db pg_restore --list < "$migration_backup" >/dev/null
  docker compose exec -T db psql --single-transaction -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/015-tournament-match-undecided-times.sql
  champions_schedule_nullable_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'tournament_matches' AND column_name = 'starts_at' AND is_nullable = 'YES')::text" </dev/null)"
  [[ "$champions_schedule_nullable_ready" == "true" || "$champions_schedule_nullable_ready" == "t" ]] || { echo "015 迁移校验失败。" >&2; exit 1; }
fi

champions_schedule_scores_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "SELECT ((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'tournament_matches' AND column_name IN ('status', 'team_a_score', 'team_b_score')) = 3)::text" </dev/null)"
if [[ "$champions_schedule_scores_ready" != "true" && "$champions_schedule_scores_ready" != "t" ]]; then
  backup_stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  migration_backup="backups/pre-016-tournament-match-scores-${short_sha}-${backup_stamp}.dump"
  umask 077
  mkdir -p backups
  echo "数据库尚未应用 016，先备份到 $migration_backup"
  docker compose exec -T db pg_dump -U niuren -d niuren --format=custom </dev/null > "$migration_backup"
  [[ -s "$migration_backup" ]] || { echo "数据库备份为空，终止迁移。" >&2; exit 1; }
  docker compose exec -T db pg_restore --list < "$migration_backup" >/dev/null
  docker compose exec -T db psql --single-transaction -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/016-tournament-match-scores.sql
  champions_schedule_scores_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "SELECT ((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'tournament_matches' AND column_name IN ('status', 'team_a_score', 'team_b_score')) = 3)::text" </dev/null)"
  [[ "$champions_schedule_scores_ready" == "true" || "$champions_schedule_scores_ready" == "t" ]] || { echo "016 迁移校验失败。" >&2; exit 1; }
fi

champions_scoring_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "SELECT (to_regclass('public.prediction_stages') IS NOT NULL AND to_regclass('public.knockout_predictions') IS NOT NULL AND to_regclass('public.knockout_results') IS NOT NULL AND to_regclass('public.user_event_scores') IS NOT NULL AND to_regclass('public.score_breakdowns') IS NOT NULL)::text" </dev/null)"
if [[ "$champions_scoring_schema_ready" != "true" && "$champions_scoring_schema_ready" != "t" ]]; then
  backup_stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  migration_backup="backups/pre-017-champions-prediction-scoring-${short_sha}-${backup_stamp}.dump"
  umask 077
  mkdir -p backups
  echo "数据库尚未应用 017，先备份到 $migration_backup"
  docker compose exec -T db pg_dump -U niuren -d niuren --format=custom </dev/null > "$migration_backup"
  [[ -s "$migration_backup" ]] || { echo "数据库备份为空，终止迁移。" >&2; exit 1; }
  docker compose exec -T db pg_restore --list < "$migration_backup" >/dev/null
  docker compose exec -T db psql --single-transaction -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/017-champions-prediction-scoring.sql
  champions_scoring_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "SELECT (to_regclass('public.prediction_stages') IS NOT NULL AND to_regclass('public.knockout_predictions') IS NOT NULL AND to_regclass('public.knockout_results') IS NOT NULL AND to_regclass('public.user_event_scores') IS NOT NULL AND to_regclass('public.score_breakdowns') IS NOT NULL)::text" </dev/null)"
  [[ "$champions_scoring_schema_ready" == "true" || "$champions_scoring_schema_ready" == "t" ]] || { echo "017 迁移校验失败。" >&2; exit 1; }
fi

champions_standings_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "SELECT (to_regclass('public.group_standings') IS NOT NULL AND to_regclass('public.group_standings_tournament_group_idx') IS NOT NULL)::text" </dev/null)"
if [[ "$champions_standings_schema_ready" != "true" && "$champions_standings_schema_ready" != "t" ]]; then
  backup_stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  migration_backup="backups/pre-018-champions-group-standings-${short_sha}-${backup_stamp}.dump"
  umask 077
  mkdir -p backups
  echo "数据库尚未应用 018，先备份到 $migration_backup"
  docker compose exec -T db pg_dump -U niuren -d niuren --format=custom </dev/null > "$migration_backup"
  [[ -s "$migration_backup" ]] || { echo "数据库备份为空，终止迁移。" >&2; exit 1; }
  docker compose exec -T db pg_restore --list < "$migration_backup" >/dev/null
  docker compose exec -T db psql --single-transaction -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/018-champions-group-standings.sql
  champions_standings_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "SELECT (to_regclass('public.group_standings') IS NOT NULL AND to_regclass('public.group_standings_tournament_group_idx') IS NOT NULL)::text" </dev/null)"
  [[ "$champions_standings_schema_ready" == "true" || "$champions_standings_schema_ready" == "t" ]] || { echo "018 迁移校验失败。" >&2; exit 1; }
fi

champions_coin_thresholds_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_event_scores_coin_threshold_check' AND conrelid = 'public.user_event_scores'::regclass)::text" </dev/null)"
if [[ "$champions_coin_thresholds_ready" != "true" && "$champions_coin_thresholds_ready" != "t" ]]; then
  backup_stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  migration_backup="backups/pre-019-champions-coin-thresholds-${short_sha}-${backup_stamp}.dump"
  umask 077
  mkdir -p backups
  echo "数据库尚未应用 019，先备份到 $migration_backup"
  docker compose exec -T db pg_dump -U niuren -d niuren --format=custom </dev/null > "$migration_backup"
  [[ -s "$migration_backup" ]] || { echo "数据库备份为空，终止迁移。" >&2; exit 1; }
  docker compose exec -T db pg_restore --list < "$migration_backup" >/dev/null
  docker compose exec -T db psql --single-transaction -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/019-champions-coin-thresholds.sql
  champions_coin_thresholds_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_event_scores_coin_threshold_check' AND conrelid = 'public.user_event_scores'::regclass)::text" </dev/null)"
  [[ "$champions_coin_thresholds_ready" == "true" || "$champions_coin_thresholds_ready" == "t" ]] || { echo "019 迁移校验失败。" >&2; exit 1; }
fi

account_avatars_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "SELECT (to_regclass('public.auth_user_avatars') IS NOT NULL AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='auth_user_avatars' AND column_name='image_data'))::text" </dev/null)"
if [[ "$account_avatars_ready" != "true" && "$account_avatars_ready" != "t" ]]; then
  backup_stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  migration_backup="backups/pre-020-account-avatars-${short_sha}-${backup_stamp}.dump"
  umask 077
  mkdir -p backups
  echo "数据库尚未应用 020，先备份到 $migration_backup"
  docker compose exec -T db pg_dump -U niuren -d niuren --format=custom </dev/null > "$migration_backup"
  [[ -s "$migration_backup" ]] || { echo "数据库备份为空，终止迁移。" >&2; exit 1; }
  docker compose exec -T db pg_restore --list < "$migration_backup" >/dev/null
  docker compose exec -T db psql --single-transaction -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/020-account-avatars.sql
  account_avatars_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "SELECT (to_regclass('public.auth_user_avatars') IS NOT NULL AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='auth_user_avatars' AND column_name='image_data'))::text" </dev/null)"
  [[ "$account_avatars_ready" == "true" || "$account_avatars_ready" == "t" ]] || { echo "020 迁移校验失败。" >&2; exit 1; }
fi

account_honors_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "SELECT (to_regclass('public.user_honors') IS NOT NULL AND to_regclass('public.user_honor_display') IS NOT NULL AND EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='auth_user_first_resident_honor' AND NOT tgisinternal) AND EXISTS (SELECT 1 FROM pg_proc WHERE proname='grant_first_resident_honor' AND position(chr(39) || 'first_resident' || chr(39) in pg_get_functiondef(oid)) > 0))::text" </dev/null)"
if [[ "$account_honors_ready" != "true" && "$account_honors_ready" != "t" ]]; then
  backup_stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  migration_backup="backups/pre-021-account-honors-${short_sha}-${backup_stamp}.dump"
  umask 077
  mkdir -p backups
  echo "数据库尚未应用 021，先备份到 $migration_backup"
  docker compose exec -T db pg_dump -U niuren -d niuren --format=custom </dev/null > "$migration_backup"
  [[ -s "$migration_backup" ]] || { echo "数据库备份为空，终止迁移。" >&2; exit 1; }
  docker compose exec -T db pg_restore --list < "$migration_backup" >/dev/null
  docker compose exec -T db psql --single-transaction -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/021-account-honors.sql
  account_honors_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "SELECT (to_regclass('public.user_honors') IS NOT NULL AND to_regclass('public.user_honor_display') IS NOT NULL AND EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='auth_user_first_resident_honor' AND NOT tgisinternal) AND EXISTS (SELECT 1 FROM pg_proc WHERE proname='grant_first_resident_honor' AND position(chr(39) || 'first_resident' || chr(39) in pg_get_functiondef(oid)) > 0))::text" </dev/null)"
  [[ "$account_honors_ready" == "true" || "$account_honors_ready" == "t" ]] || { echo "021 迁移校验失败。" >&2; exit 1; }
fi

account_checkins_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "SELECT (to_regclass('public.user_checkins') IS NOT NULL AND EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid=to_regclass('public.user_checkins') AND conname='user_checkins_user_date_key' AND contype='u'))::text" </dev/null)"
if [[ "$account_checkins_ready" != "true" && "$account_checkins_ready" != "t" ]]; then
  backup_stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  migration_backup="backups/pre-022-account-checkins-${short_sha}-${backup_stamp}.dump"
  umask 077
  mkdir -p backups
  echo "数据库尚未应用 022，先备份到 $migration_backup"
  docker compose exec -T db pg_dump -U niuren -d niuren --format=custom </dev/null > "$migration_backup"
  [[ -s "$migration_backup" ]] || { echo "数据库备份为空，终止迁移。" >&2; exit 1; }
  docker compose exec -T db pg_restore --list < "$migration_backup" >/dev/null
  docker compose exec -T db psql --single-transaction -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/022-account-checkins.sql
  account_checkins_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "SELECT (to_regclass('public.user_checkins') IS NOT NULL AND EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid=to_regclass('public.user_checkins') AND conname='user_checkins_user_date_key' AND contype='u'))::text" </dev/null)"
  [[ "$account_checkins_ready" == "true" || "$account_checkins_ready" == "t" ]] || { echo "022 迁移校验失败。" >&2; exit 1; }
fi

account_resident_status_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='auth_users' AND column_name='selected_resident_status_id' AND data_type='text' AND is_nullable='YES')::text" </dev/null)"
if [[ "$account_resident_status_ready" != "true" && "$account_resident_status_ready" != "t" ]]; then
  backup_stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  migration_backup="backups/pre-023-account-resident-status-${short_sha}-${backup_stamp}.dump"
  umask 077
  mkdir -p backups
  echo "数据库尚未应用 023，先备份到 $migration_backup"
  docker compose exec -T db pg_dump -U niuren -d niuren --format=custom </dev/null > "$migration_backup"
  [[ -s "$migration_backup" ]] || { echo "数据库备份为空，终止迁移。" >&2; exit 1; }
  docker compose exec -T db pg_restore --list < "$migration_backup" >/dev/null
  docker compose exec -T db psql --single-transaction -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/023-account-resident-status.sql
  account_resident_status_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='auth_users' AND column_name='selected_resident_status_id' AND data_type='text' AND is_nullable='YES')::text" </dev/null)"
  [[ "$account_resident_status_ready" == "true" || "$account_resident_status_ready" == "t" ]] || { echo "023 迁移校验失败。" >&2; exit 1; }
fi

account_niu_address_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='auth_users' AND column_name='niu_address' AND data_type='text' AND is_nullable='YES')::text" </dev/null)"
if [[ "$account_niu_address_ready" != "true" && "$account_niu_address_ready" != "t" ]]; then
  backup_stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  migration_backup="backups/pre-024-account-niu-address-${short_sha}-${backup_stamp}.dump"
  umask 077
  mkdir -p backups
  echo "数据库尚未应用 024，先备份到 $migration_backup"
  docker compose exec -T db pg_dump -U niuren -d niuren --format=custom </dev/null > "$migration_backup"
  [[ -s "$migration_backup" ]] || { echo "数据库备份为空，终止迁移。" >&2; exit 1; }
  docker compose exec -T db pg_restore --list < "$migration_backup" >/dev/null
  docker compose exec -T db psql --single-transaction -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/024-account-niu-address.sql
  account_niu_address_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='auth_users' AND column_name='niu_address' AND data_type='text' AND is_nullable='YES')::text" </dev/null)"
  [[ "$account_niu_address_ready" == "true" || "$account_niu_address_ready" == "t" ]] || { echo "024 迁移校验失败。" >&2; exit 1; }
fi

champions_schedule_data_ready="false"
champions_schedule_migration_table="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "SELECT (to_regclass('public.site_data_migrations') IS NOT NULL)::text" </dev/null)"
if [[ "$champions_schedule_migration_table" == "true" || "$champions_schedule_migration_table" == "t" ]]; then
  champions_schedule_data_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "SELECT EXISTS (SELECT 1 FROM site_data_migrations WHERE id='025-champions-shanghai-schedule')::text" </dev/null)"
fi
if [[ "$champions_schedule_data_ready" != "true" && "$champions_schedule_data_ready" != "t" ]]; then
  backup_stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  migration_backup="backups/pre-025-champions-shanghai-schedule-${short_sha}-${backup_stamp}.dump"
  umask 077
  mkdir -p backups
  echo "数据库尚未应用 025，先备份到 $migration_backup"
  docker compose exec -T db pg_dump -U niuren -d niuren --format=custom </dev/null > "$migration_backup"
  [[ -s "$migration_backup" ]] || { echo "数据库备份为空，终止迁移。" >&2; exit 1; }
  docker compose exec -T db pg_restore --list < "$migration_backup" >/dev/null
  docker compose exec -T db psql --single-transaction -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/025-champions-shanghai-schedule.sql
  champions_schedule_data_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "SELECT EXISTS (SELECT 1 FROM site_data_migrations WHERE id='025-champions-shanghai-schedule')::text" </dev/null)"
  [[ "$champions_schedule_data_ready" == "true" || "$champions_schedule_data_ready" == "t" ]] || { echo "025 迁移校验失败。" >&2; exit 1; }
fi

live_checkin_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "SELECT (to_regclass('public.account_live_checkin_tokens') IS NOT NULL AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='user_checkins' AND column_name='source' AND data_type='text' AND column_default LIKE '%manual%') AND EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid=to_regclass('public.user_checkins') AND conname='user_checkins_source_check' AND contype='c'))::text" </dev/null)"
if [[ "$live_checkin_schema_ready" != "true" && "$live_checkin_schema_ready" != "t" ]]; then
  backup_stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  migration_backup="backups/pre-026-account-live-checkin-${short_sha}-${backup_stamp}.dump"
  umask 077
  mkdir -p backups
  echo "数据库尚未应用 026，先备份到 $migration_backup"
  docker compose exec -T db pg_dump -U niuren -d niuren --format=custom </dev/null > "$migration_backup"
  [[ -s "$migration_backup" ]] || { echo "数据库备份为空，终止迁移。" >&2; exit 1; }
  docker compose exec -T db pg_restore --list < "$migration_backup" >/dev/null
  docker compose exec -T db psql --single-transaction -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/026-account-live-checkin.sql
  live_checkin_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "SELECT (to_regclass('public.account_live_checkin_tokens') IS NOT NULL AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='user_checkins' AND column_name='source' AND data_type='text' AND column_default LIKE '%manual%') AND EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid=to_regclass('public.user_checkins') AND conname='user_checkins_source_check' AND contype='c'))::text" </dev/null)"
  [[ "$live_checkin_schema_ready" == "true" || "$live_checkin_schema_ready" == "t" ]] || { echo "026 迁移校验失败。" >&2; exit 1; }
fi

champions_group_assignments_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "SELECT ((SELECT COUNT(*) FROM tournament_group_teams WHERE tournament_id='champions-shanghai-2026')=16 AND (SELECT COUNT(*) FROM (VALUES ('champions-shanghai-2026-a','100t',1),('champions-shanghai-2026-a','t1',2),('champions-shanghai-2026-a','jdg',3),('champions-shanghai-2026-a','fut',4),('champions-shanghai-2026-b','ge',1),('champions-shanghai-2026-b','vit',2),('champions-shanghai-2026-b','loud',3),('champions-shanghai-2026-b','edg',4),('champions-shanghai-2026-c','tl',1),('champions-shanghai-2026-c','prx',2),('champions-shanghai-2026-c','tyl',3),('champions-shanghai-2026-c','g2',4),('champions-shanghai-2026-d','ns',1),('champions-shanghai-2026-d','nrg',2),('champions-shanghai-2026-d','kc',3),('champions-shanghai-2026-d','xlg',4)) AS expected(group_id,team_id,display_order) JOIN tournament_group_teams actual ON actual.tournament_id='champions-shanghai-2026' AND actual.group_id=expected.group_id AND actual.team_id=expected.team_id AND actual.display_order=expected.display_order)=16)::text" </dev/null)"
if [[ "$champions_group_assignments_ready" != "true" && "$champions_group_assignments_ready" != "t" ]]; then
  backup_stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  migration_backup="backups/pre-027-champions-shanghai-groups-${short_sha}-${backup_stamp}.dump"
  umask 077
  mkdir -p backups
  echo "数据库尚未补齐上海冠军赛分组，先备份到 $migration_backup"
  docker compose exec -T db pg_dump -U niuren -d niuren --format=custom </dev/null > "$migration_backup"
  [[ -s "$migration_backup" ]] || { echo "数据库备份为空，终止迁移。" >&2; exit 1; }
  docker compose exec -T db pg_restore --list < "$migration_backup" >/dev/null
  docker compose exec -T db psql --single-transaction -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/027-champions-shanghai-groups.sql
  champions_group_assignments_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "SELECT ((SELECT COUNT(*) FROM tournament_group_teams WHERE tournament_id='champions-shanghai-2026')=16 AND (SELECT COUNT(*) FROM (VALUES ('champions-shanghai-2026-a','100t',1),('champions-shanghai-2026-a','t1',2),('champions-shanghai-2026-a','jdg',3),('champions-shanghai-2026-a','fut',4),('champions-shanghai-2026-b','ge',1),('champions-shanghai-2026-b','vit',2),('champions-shanghai-2026-b','loud',3),('champions-shanghai-2026-b','edg',4),('champions-shanghai-2026-c','tl',1),('champions-shanghai-2026-c','prx',2),('champions-shanghai-2026-c','tyl',3),('champions-shanghai-2026-c','g2',4),('champions-shanghai-2026-d','ns',1),('champions-shanghai-2026-d','nrg',2),('champions-shanghai-2026-d','kc',3),('champions-shanghai-2026-d','xlg',4)) AS expected(group_id,team_id,display_order) JOIN tournament_group_teams actual ON actual.tournament_id='champions-shanghai-2026' AND actual.group_id=expected.group_id AND actual.team_id=expected.team_id AND actual.display_order=expected.display_order)=16)::text" </dev/null)"
  [[ "$champions_group_assignments_ready" == "true" || "$champions_group_assignments_ready" == "t" ]] || { echo "027 迁移校验失败。" >&2; exit 1; }
fi

champions_playoffs_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "SELECT (to_regclass('public.playoff_bracket_seeds') IS NOT NULL AND to_regclass('public.playoff_match_predictions') IS NOT NULL AND to_regclass('public.playoff_match_predictions_tournament_user_idx') IS NOT NULL AND to_regclass('public.playoff_match_results') IS NOT NULL)::text" </dev/null)"
if [[ "$champions_playoffs_schema_ready" != "true" && "$champions_playoffs_schema_ready" != "t" ]]; then
  backup_stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  migration_backup="backups/pre-028-champions-shanghai-playoffs-${short_sha}-${backup_stamp}.dump"
  umask 077
  mkdir -p backups
  echo "数据库尚未应用 028，先备份到 $migration_backup"
  docker compose exec -T db pg_dump -U niuren -d niuren --format=custom </dev/null > "$migration_backup"
  [[ -s "$migration_backup" ]] || { echo "数据库备份为空，终止迁移。" >&2; exit 1; }
  docker compose exec -T db pg_restore --list < "$migration_backup" >/dev/null
  docker compose exec -T db psql --single-transaction -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/028-champions-shanghai-playoffs.sql
  champions_playoffs_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "SELECT (to_regclass('public.playoff_bracket_seeds') IS NOT NULL AND to_regclass('public.playoff_match_predictions') IS NOT NULL AND to_regclass('public.playoff_match_predictions_tournament_user_idx') IS NOT NULL AND to_regclass('public.playoff_match_results') IS NOT NULL)::text" </dev/null)"
  [[ "$champions_playoffs_schema_ready" == "true" || "$champions_playoffs_schema_ready" == "t" ]] || { echo "028 迁移校验失败。" >&2; exit 1; }
fi

announcements_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "SELECT (to_regclass('public.announcements') IS NOT NULL AND to_regclass('public.announcement_acknowledgements') IS NOT NULL AND to_regclass('public.announcements_current_idx') IS NOT NULL AND to_regclass('public.announcement_acknowledgements_user_idx') IS NOT NULL)::text" </dev/null)"
if [[ "$announcements_schema_ready" != "true" && "$announcements_schema_ready" != "t" ]]; then
  backup_stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  migration_backup="backups/pre-029-announcements-${short_sha}-${backup_stamp}.dump"
  umask 077
  mkdir -p backups
  echo "数据库尚未应用 029 公告结构，先备份到 $migration_backup"
  docker compose exec -T db pg_dump -U niuren -d niuren --format=custom </dev/null > "$migration_backup"
  [[ -s "$migration_backup" ]] || { echo "数据库备份为空，终止迁移。" >&2; exit 1; }
  docker compose exec -T db pg_restore --list < "$migration_backup" >/dev/null
  docker compose exec -T db psql --single-transaction -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/029-announcements.sql
  announcements_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "SELECT (to_regclass('public.announcements') IS NOT NULL AND to_regclass('public.announcement_acknowledgements') IS NOT NULL AND to_regclass('public.announcements_current_idx') IS NOT NULL AND to_regclass('public.announcement_acknowledgements_user_idx') IS NOT NULL)::text" </dev/null)"
  [[ "$announcements_schema_ready" == "true" || "$announcements_schema_ready" == "t" ]] || { echo "029 公告迁移校验失败。" >&2; exit 1; }
fi

admin_roles_schema_query="SELECT (EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='auth_users' AND column_name='role') AND EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.auth_audit_events'::regclass AND conname='auth_audit_events_action_check' AND pg_get_constraintdef(oid) LIKE '%set-role%'))::text"
admin_roles_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "$admin_roles_schema_query" </dev/null)"
if [[ "$admin_roles_schema_ready" != "true" && "$admin_roles_schema_ready" != "t" ]]; then
  backup_stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  migration_backup="backups/pre-041-account-admin-roles-${short_sha}-${backup_stamp}.dump"
  umask 077
  mkdir -p backups
  docker compose exec -T db pg_dump -U niuren -d niuren --format=custom </dev/null > "$migration_backup"
  [[ -s "$migration_backup" ]] || { echo "041 迁移备份为空。" >&2; exit 1; }
  docker compose exec -T db pg_restore --list < "$migration_backup" >/dev/null
  docker compose exec -T db psql --single-transaction -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/041-account-admin-roles.sql
  admin_roles_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "$admin_roles_schema_query" </dev/null)"
  [[ "$admin_roles_schema_ready" == "true" || "$admin_roles_schema_ready" == "t" ]] || { echo "041 管理员角色迁移校验失败。" >&2; exit 1; }
fi

merge_calf_scores_schema_query="SELECT (to_regclass('public.merge_calf_scores') IS NOT NULL AND to_regclass('public.merge_calf_scores_rank_idx') IS NOT NULL)::text"
merge_calf_scores_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "$merge_calf_scores_schema_query" </dev/null)"
if [[ "$merge_calf_scores_schema_ready" != "true" && "$merge_calf_scores_schema_ready" != "t" ]]; then
  backup_stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  migration_backup="backups/pre-042-merge-calf-scores-${short_sha}-${backup_stamp}.dump"
  umask 077
  mkdir -p backups
  echo "合成大牛崽排行榜尚未建表，先备份到 $migration_backup"
  docker compose exec -T db pg_dump -U niuren -d niuren --format=custom </dev/null > "$migration_backup"
  [[ -s "$migration_backup" ]] || { echo "042 迁移备份为空。" >&2; exit 1; }
  docker compose exec -T db pg_restore --list < "$migration_backup" >/dev/null
  docker compose exec -T db psql --single-transaction -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/042-merge-calf-scores.sql
  merge_calf_scores_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "$merge_calf_scores_schema_query" </dev/null)"
  [[ "$merge_calf_scores_schema_ready" == "true" || "$merge_calf_scores_schema_ready" == "t" ]] || { echo "042 合成大牛崽排行榜迁移校验失败。" >&2; exit 1; }
fi

# Check full 043 structure, not just the presence of a table/index name.
merge_calf_integrity_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren < deploy/check-merge-calf-schema.sql)"
if [[ "$merge_calf_integrity_ready" != "true" && "$merge_calf_integrity_ready" != "t" ]]; then
  backup_stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  migration_backup="backups/pre-043-merge-calf-integrity-${short_sha}-${backup_stamp}.dump"
  umask 077
  mkdir -p backups
  docker compose exec -T db pg_dump -U niuren -d niuren --format=custom </dev/null > "$migration_backup"
  [[ -s "$migration_backup" ]] || { echo "043 迁移备份为空。" >&2; exit 1; }
  docker compose exec -T db pg_restore --list < "$migration_backup" >/dev/null
  docker compose exec -T db psql -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/043-merge-calf-score-integrity.sql
  merge_calf_integrity_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren < deploy/check-merge-calf-schema.sql)"
  [[ "$merge_calf_integrity_ready" == "true" || "$merge_calf_integrity_ready" == "t" ]] || { echo "043 排行榜结构校验失败。" >&2; exit 1; }
fi

cinema_schema_query="SELECT (to_regclass('public.cinema_games') IS NOT NULL AND to_regclass('public.cinema_clips') IS NOT NULL)::text"
cinema_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "$cinema_schema_query" </dev/null)"
if [[ "$cinema_schema_ready" != "true" && "$cinema_schema_ready" != "t" ]]; then
  backup_stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  migration_backup="backups/pre-044-cinema-${short_sha}-${backup_stamp}.dump"
  umask 077
  mkdir -p backups
  docker compose exec -T db pg_dump -U niuren -d niuren --format=custom </dev/null > "$migration_backup"
  [[ -s "$migration_backup" ]] || { echo "044 迁移备份为空。" >&2; exit 1; }
  docker compose exec -T db pg_restore --list < "$migration_backup" >/dev/null
  docker compose exec -T db psql -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/044-cinema.sql
  cinema_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "$cinema_schema_query" </dev/null)"
  [[ "$cinema_schema_ready" == "true" || "$cinema_schema_ready" == "t" ]] || { echo "044 牛棚放映厅结构校验失败。" >&2; exit 1; }
fi

cinema_submissions_schema_query="SELECT (to_regclass('public.cinema_submissions') IS NOT NULL)::text"
cinema_submissions_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "$cinema_submissions_schema_query" </dev/null)"
if [[ "$cinema_submissions_schema_ready" != "true" && "$cinema_submissions_schema_ready" != "t" ]]; then
  backup_stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  migration_backup="backups/pre-046-cinema-submissions-${short_sha}-${backup_stamp}.dump"
  umask 077
  mkdir -p backups
  docker compose exec -T db pg_dump -U niuren -d niuren --format=custom </dev/null > "$migration_backup"
  [[ -s "$migration_backup" ]] || { echo "046 迁移备份为空。" >&2; exit 1; }
  docker compose exec -T db pg_restore --list < "$migration_backup" >/dev/null
  docker compose exec -T db psql -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/046-cinema-submissions.sql
  cinema_submissions_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "$cinema_submissions_schema_query" </dev/null)"
  [[ "$cinema_submissions_schema_ready" == "true" || "$cinema_submissions_schema_ready" == "t" ]] || { echo "046 放映厅投稿结构校验失败。" >&2; exit 1; }
fi

announcement_images_schema_query="SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.announcements'::regclass AND conname='announcements_image_url_check' AND pg_get_constraintdef(oid) LIKE '%/api/announcement-images/%')::text"
announcement_images_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "$announcement_images_schema_query" </dev/null)"
if [[ "$announcement_images_schema_ready" != "true" && "$announcement_images_schema_ready" != "t" ]]; then
  backup_stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  migration_backup="backups/pre-040-announcement-upload-images-${short_sha}-${backup_stamp}.dump"
  umask 077
  mkdir -p backups
  docker compose exec -T db pg_dump -U niuren -d niuren --format=custom </dev/null > "$migration_backup"
  [[ -s "$migration_backup" ]] || { echo "040 迁移备份为空。" >&2; exit 1; }
  docker compose exec -T db pg_restore --list < "$migration_backup" >/dev/null
  docker compose exec -T db psql --single-transaction -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/040-announcement-upload-images.sql
  announcement_images_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "$announcement_images_schema_query" </dev/null)"
  [[ "$announcement_images_schema_ready" == "true" || "$announcement_images_schema_ready" == "t" ]] || { echo "040 公告配图迁移校验失败。" >&2; exit 1; }
fi

champions_playoff_deadline_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "SELECT EXISTS (SELECT 1 FROM site_data_migrations WHERE id='030-champions-shanghai-playoff-deadline')::text" </dev/null)"
if [[ "$champions_playoff_deadline_ready" != "true" && "$champions_playoff_deadline_ready" != "t" ]]; then
  backup_stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  migration_backup="backups/pre-030-champions-shanghai-playoff-deadline-${short_sha}-${backup_stamp}.dump"
  umask 077
  mkdir -p backups
  echo "数据库尚未应用淘汰赛截止时间调整，先备份到 $migration_backup"
  docker compose exec -T db pg_dump -U niuren -d niuren --format=custom </dev/null > "$migration_backup"
  [[ -s "$migration_backup" ]] || { echo "数据库备份为空，终止迁移。" >&2; exit 1; }
  docker compose exec -T db pg_restore --list < "$migration_backup" >/dev/null
  docker compose exec -T db psql --single-transaction -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/030-champions-shanghai-playoff-deadline.sql
  champions_playoff_deadline_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "SELECT EXISTS (SELECT 1 FROM site_data_migrations WHERE id='030-champions-shanghai-playoff-deadline')::text" </dev/null)"
  [[ "$champions_playoff_deadline_ready" == "true" || "$champions_playoff_deadline_ready" == "t" ]] || { echo "030 迁移校验失败。" >&2; exit 1; }
fi

profile_location_schema_query="SELECT (COUNT(*)=3 AND BOOL_AND(is_nullable='YES' AND data_type=CASE WHEN column_name='locationUpdatedAt' THEN 'timestamp with time zone' ELSE 'text' END) AND to_regclass('public.auth_users_location_idx') IS NOT NULL)::text FROM information_schema.columns WHERE table_schema='public' AND table_name='auth_users' AND column_name IN ('locationProvince','locationCity','locationUpdatedAt')"
profile_location_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "$profile_location_schema_query" </dev/null)"
if [[ "$profile_location_schema_ready" != "true" && "$profile_location_schema_ready" != "t" ]]; then
  backup_stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  migration_backup="backups/pre-031-profile-location-${short_sha}-${backup_stamp}.dump"
  umask 077
  mkdir -p backups
  echo "数据库尚未应用 031 位置资料结构，先备份到 $migration_backup"
  docker compose exec -T db pg_dump -U niuren -d niuren --format=custom </dev/null > "$migration_backup"
  [[ -s "$migration_backup" ]] || { echo "数据库备份为空，终止迁移。" >&2; exit 1; }
  docker compose exec -T db pg_restore --list < "$migration_backup" >/dev/null
  docker compose exec -T db psql --single-transaction -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/031-profile-location.sql
  profile_location_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "$profile_location_schema_query" </dev/null)"
  [[ "$profile_location_schema_ready" == "true" || "$profile_location_schema_ready" == "t" ]] || { echo "031 位置资料迁移校验失败。" >&2; exit 1; }
fi

companion_schema_query="SELECT (to_regclass('public.user_companion_stats') IS NOT NULL AND to_regclass('public.user_companion_daily') IS NOT NULL AND to_regclass('public.companion_sessions') IS NOT NULL AND to_regclass('public.companion_points_ledger') IS NOT NULL AND to_regclass('public.companion_points_ledger_user_created_idx') IS NOT NULL)::text"
companion_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "$companion_schema_query" </dev/null)"
if [[ "$companion_schema_ready" != "true" && "$companion_schema_ready" != "t" ]]; then
  backup_stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  migration_backup="backups/pre-035-companion-${short_sha}-${backup_stamp}.dump"
  umask 077
  mkdir -p backups
  echo "陪伴账务尚未应用 035，备份并校验后迁移。"
  docker compose exec -T db pg_dump -U niuren -d niuren --format=custom </dev/null > "$migration_backup"
  [[ -s "$migration_backup" ]] || { echo "035 迁移备份为空。" >&2; exit 1; }
  docker compose exec -T db pg_restore --list < "$migration_backup" >/dev/null
  docker compose exec -T db psql -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/035-companion.sql
  companion_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "$companion_schema_query" </dev/null)"
  [[ "$companion_schema_ready" == "true" || "$companion_schema_ready" == "t" ]] || { echo "035 陪伴账务迁移校验失败。" >&2; exit 1; }
fi

companion_live_schema_query="SELECT (to_regclass('public.user_companion_live_sessions') IS NOT NULL AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='user_companion_stats' AND column_name='presence_live_session_id' AND udt_name='uuid') AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='user_companion_stats' AND column_name='presence_authority_observed_at' AND udt_name='timestamptz'))::text"
companion_live_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "$companion_live_schema_query" </dev/null)"
if [[ "$companion_live_schema_ready" != "true" && "$companion_live_schema_ready" != "t" ]]; then
  backup_stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  migration_backup="backups/pre-036-companion-live-${short_sha}-${backup_stamp}.dump"
  umask 077
  mkdir -p backups
  echo "陪伴本场统计尚未应用 036，备份并校验后迁移。"
  docker compose exec -T db pg_dump -U niuren -d niuren --format=custom </dev/null > "$migration_backup"
  [[ -s "$migration_backup" ]] || { echo "036 迁移备份为空。" >&2; exit 1; }
  docker compose exec -T db pg_restore --list < "$migration_backup" >/dev/null
  docker compose exec -T db psql -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/036-companion-live-sessions.sql
  companion_live_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "$companion_live_schema_query" </dev/null)"
  [[ "$companion_live_schema_ready" == "true" || "$companion_live_schema_ready" == "t" ]] || { echo "036 本场陪伴迁移校验失败。" >&2; exit 1; }
fi

companion_store_schema_query="SELECT (to_regclass('public.user_companion_ownership') IS NOT NULL AND to_regclass('public.user_companion_purchases_idx') IS NOT NULL AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='user_companion_stats' AND column_name='selected_companion_id') AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='companion_points_ledger' AND column_name='metadata'))::text"
companion_store_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "$companion_store_schema_query" </dev/null)"
if [[ "$companion_store_schema_ready" != "true" && "$companion_store_schema_ready" != "t" ]]; then
  backup_stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  migration_backup="backups/pre-037-companion-store-${short_sha}-${backup_stamp}.dump"
  umask 077
  mkdir -p backups
  docker compose exec -T db pg_dump -U niuren -d niuren --format=custom </dev/null > "$migration_backup"
  [[ -s "$migration_backup" ]] || { echo "037 迁移备份为空。" >&2; exit 1; }
  docker compose exec -T db pg_restore --list < "$migration_backup" >/dev/null
  docker compose exec -T db psql -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/037-companion-store.sql
  companion_store_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "$companion_store_schema_query" </dev/null)"
  [[ "$companion_store_schema_ready" == "true" || "$companion_store_schema_ready" == "t" ]] || { echo "037 公仔商店迁移校验失败。" >&2; exit 1; }
fi
interaction_rewards_schema_query="SELECT (to_regclass('public.interaction_reward_submissions') IS NOT NULL AND to_regclass('public.interaction_reward_submissions_target_idx') IS NOT NULL AND to_regclass('public.point_reward_notifications') IS NOT NULL AND to_regclass('public.point_reward_notifications_unread_idx') IS NOT NULL)::text"
interaction_rewards_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "$interaction_rewards_schema_query" </dev/null)"
if [[ "$interaction_rewards_schema_ready" != "true" && "$interaction_rewards_schema_ready" != "t" ]]; then
  backup_stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  migration_backup="backups/pre-038-interaction-rewards-${short_sha}-${backup_stamp}.dump"
  umask 077
  mkdir -p backups
  docker compose exec -T db pg_dump -U niuren -d niuren --format=custom </dev/null > "$migration_backup"
  [[ -s "$migration_backup" ]] || { echo "038 迁移备份为空。" >&2; exit 1; }
  docker compose exec -T db pg_restore --list < "$migration_backup" >/dev/null
  docker compose exec -T db psql -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/038-interaction-rewards.sql
  interaction_rewards_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "$interaction_rewards_schema_query" </dev/null)"
  [[ "$interaction_rewards_schema_ready" == "true" || "$interaction_rewards_schema_ready" == "t" ]] || { echo "038 互动积分迁移校验失败。" >&2; exit 1; }
fi
note_rewards_schema_query="SELECT (EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='interaction_reward_submissions' AND column_name='event_id' AND is_nullable='YES') AND EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conrelid='public.interaction_reward_submissions'::regclass AND c.conname='interaction_reward_submissions_source_check' AND pg_get_constraintdef(c.oid) LIKE '%niuren_note%') AND EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conrelid='public.interaction_reward_submissions'::regclass AND c.conname='interaction_reward_submissions_target_check'))::text"
note_rewards_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "$note_rewards_schema_query" </dev/null)"
if [[ "$note_rewards_schema_ready" != "true" && "$note_rewards_schema_ready" != "t" ]]; then
  backup_stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  migration_backup="backups/pre-039-note-rewards-${short_sha}-${backup_stamp}.dump"
  umask 077
  mkdir -p backups
  docker compose exec -T db pg_dump -U niuren -d niuren --format=custom </dev/null > "$migration_backup"
  [[ -s "$migration_backup" ]] || { echo "039 迁移备份为空。" >&2; exit 1; }
  docker compose exec -T db pg_restore --list < "$migration_backup" >/dev/null
  docker compose exec -T db psql -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/039-note-rewards.sql
  note_rewards_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "$note_rewards_schema_query" </dev/null)"
  [[ "$note_rewards_schema_ready" == "true" || "$note_rewards_schema_ready" == "t" ]] || { echo "039 便利贴奖励迁移校验失败。" >&2; exit 1; }
fi
bash deploy/backfill-event-stickers.sh "$short_sha"

# Preserve the deployed domain/certificate configuration; install only new rules.
python3 deploy/nginx/install-companion-store-locations.py "$remote_dir" "$short_sha"
python3 deploy/nginx/install-announcement-image-locations.py "$remote_dir" "$short_sha"
python3 deploy/nginx/install-cinema-locations.py "$remote_dir" "$short_sha"
python3 deploy/nginx/install-community-locations.py "$remote_dir" "$short_sha"
python3 deploy/nginx/install-merge-calf-locations.py "$remote_dir" "$short_sha" "$site_url"

if [[ "$voice_release" == "true" ]]; then
  voice_schema_query="SELECT (to_regclass('voice_codes') IS NOT NULL AND to_regclass('voice_sessions') IS NOT NULL AND to_regclass('voice_worker_sessions') IS NOT NULL AND to_regclass('voice_worker_events') IS NOT NULL AND to_regclass('voice_request_limits') IS NOT NULL AND to_regclass('voice_admin_audit') IS NOT NULL AND to_regclass('voice_one_fixed_per_user') IS NOT NULL AND to_regclass('voice_one_temporary_per_browser') IS NOT NULL AND to_regclass('voice_one_live_session_per_code') IS NOT NULL)::text"
  voice_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "$voice_schema_query" </dev/null)"
  if [[ "$voice_schema_ready" != "true" && "$voice_schema_ready" != "t" ]]; then
    backup_stamp="$(date -u +%Y%m%dT%H%M%SZ)"
    migration_backup="backups/pre-034-voice-${short_sha}-${backup_stamp}.dump"
    umask 077
    mkdir -p backups
    echo "牛棚语音尚未应用 034，备份并校验后执行本次授权迁移。"
    docker compose exec -T db pg_dump -U niuren -d niuren --format=custom </dev/null > "$migration_backup"
    [[ -s "$migration_backup" ]] || { echo "034 迁移备份为空。" >&2; exit 1; }
    docker compose exec -T db pg_restore --list < "$migration_backup" >/dev/null
    docker compose exec -T db psql -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/034-voice-codes-and-sessions.sql
    voice_schema_ready="$(docker compose exec -T db psql -v ON_ERROR_STOP=1 -At -U niuren -d niuren -c "$voice_schema_query" </dev/null)"
    [[ "$voice_schema_ready" == "true" || "$voice_schema_ready" == "t" ]] || { echo "034 迁移校验失败。" >&2; exit 1; }
  fi
  voice_env_backup="runtime/voice-release/env-before-${short_sha}.env"
  cp -p .env "$voice_env_backup"
  chmod 600 "$voice_env_backup"
  python3 deploy/kook/update-voice-test-env.py runtime/voice-release/pending.env .env
  rm runtime/voice-release/pending.env
fi

sed -i "s/^IMAGE_TAG=.*/IMAGE_TAG=sha-$short_sha/" .env
[[ "$(sed -n 's/^IMAGE_TAG=//p' .env | head -n 1)" == "sha-$short_sha" ]] || {
  echo "VPS 镜像标签写入失败。" >&2
  exit 1
}
docker compose up -d web
if [[ "$voice_release" == "true" ]]; then
  docker compose --profile voice up -d voice-worker
  voice_container="$(docker compose --profile voice ps -q voice-worker)"
  [[ "$(docker inspect "$voice_container" --format '{{.Config.Image}}')" == "$expected_image_ref" ]] || { echo "Voice Worker 镜像校验失败。" >&2; exit 1; }
  voice_healthy="false"
  for _ in {1..24}; do
    if [[ "$(docker inspect "$voice_container" --format '{{.State.Health.Status}}')" == "healthy" ]]; then voice_healthy="true"; break; fi
    sleep 5
  done
  [[ "$voice_healthy" == "true" ]] || { echo "Voice Worker 未通过健康检查。" >&2; exit 1; }
  python3 deploy/nginx/install-voice-locations.py "$remote_dir" "$short_sha"
fi

container_id="$(docker compose ps -q web)"
[[ -n "$container_id" ]] || { echo "未找到 Web 容器。" >&2; exit 1; }
running_image_ref="$(docker inspect "$container_id" --format '{{.Config.Image}}')"
[[ "$running_image_ref" == "$expected_image_ref" ]] || {
  echo "运行镜像不一致：期望 $expected_image_ref，实际 $running_image_ref" >&2
  exit 1
}

web_port="$(sed -n 's/^WEB_PORT=//p' .env | head -n 1)"
web_port="${web_port:-3000}"
for _ in {1..12}; do
  if curl --fail --silent --show-error "http://127.0.0.1:${web_port}/health"; then
    echo
    python3 deploy/check-merge-calf-api.py "$site_url" "127.0.0.1"
    trap - EXIT
    current_static_target="$(readlink -f "$static_root/current")"
    current_static_release="$(basename "$current_static_target")"
    if [[ -d "$current_static_target" && "$current_static_release" == "$static_release" ]]; then
      find "$static_root/releases" -mindepth 1 -maxdepth 1 -type d ! -name "$current_static_release" -exec rm -rf -- {} + || \
        echo "警告：旧静态资源集合清理失败，请稍后手动检查 $static_root/releases。" >&2
    else
      echo "警告：current 静态资源已被其他发布切换，跳过旧集合清理。" >&2
    fi
    docker compose ps web
    df -h "$remote_dir" | tail -n 1
    exit 0
  fi
  sleep 5
done
echo "新容器未在一分钟内通过健康检查。" >&2
exit 1
REMOTE_SCRIPT

running_image_ref="$(ssh "${ssh_options[@]}" "$deploy_target" bash -s -- "$remote_dir" <<'VERIFY_REMOTE_IMAGE'
set -Eeuo pipefail
cd "$1"
container_id="$(docker compose ps -q web)"
[[ -n "$container_id" ]]
docker inspect "$container_id" --format '{{.Config.Image}}'
VERIFY_REMOTE_IMAGE
)"
[[ "$running_image_ref" == "$image_ref" ]] || {
  echo "发布后镜像校验失败：期望 $image_ref，实际 ${running_image_ref:-<空>}" >&2
  exit 1
}

echo "[6/6] 公网健康检查"
curl --fail --silent --show-error "$site_url/health"
echo
python3 "$root_dir/deploy/check-merge-calf-api.py" "$site_url"
echo "发布完成：$short_sha → $site_url"
echo "Actions：https://github.com/${github_repo}/actions"
