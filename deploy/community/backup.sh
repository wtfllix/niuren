#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

root_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$root_dir"
env_file="${COMMUNITY_ENV_FILE:-deploy/community/.env.local}"
backup_root="${COMMUNITY_BACKUP_DIR:-$root_dir/.local/community/backups}"
compose_file="${COMMUNITY_COMPOSE_FILE:-deploy/community/compose.yaml}"
if [[ -z "${COMMUNITY_COMPOSE_FILE:-}" && -r "$env_file" ]] && grep -q '^COMMUNITY_IMAGE_TAG=sha-' "$env_file"; then
  compose_file="deploy/community/compose.production.yaml"
fi
compose=(docker compose --env-file "$env_file" -f "$compose_file")
for utility in docker tar gzip sha256sum; do command -v "$utility" >/dev/null; done
[[ -r "$env_file" ]] || { echo "缺少社区环境文件。" >&2; exit 1; }
[[ -n "$("${compose[@]}" ps --status running -q backend)" ]] || { echo "后台未运行，请先确认实例状态。" >&2; exit 1; }
mkdir -p "$backup_root"
backup_stamp="$(date -u +%Y%m%dT%H%M%SZ)"
partial_dir="$(mktemp -d "$backup_root/.incomplete-$backup_stamp-XXXXXX")"

resume_backend() { "${compose[@]}" start backend >/dev/null; }
trap resume_backend EXIT
echo "暂停社区后台写入，开始一致性备份。"
"${compose[@]}" stop backend >/dev/null
# Ephemeral helpers use the same image and uploads volume without starting the web service.
"${compose[@]}" run --rm --no-deps -T --entrypoint node backend niuren-media-cli.cjs verify-local > "$partial_dir/media-check.json"
"${compose[@]}" exec -T mysql sh -c 'MYSQL_PWD="$MYSQL_PASSWORD" exec mysqldump --single-transaction --no-tablespaces -u "$MYSQL_USER" "$MYSQL_DATABASE"' > "$partial_dir/database.sql"
gzip "$partial_dir/database.sql"
"${compose[@]}" run --rm --no-deps -T --entrypoint tar backend -czf - -C /app/uploads . > "$partial_dir/uploads.tar.gz"
gzip -t "$partial_dir/database.sql.gz"
tar -tzf "$partial_dir/uploads.tar.gz" >/dev/null
(cd "$partial_dir" && sha256sum database.sql.gz uploads.tar.gz media-check.json > SHA256SUMS && sha256sum -c SHA256SUMS)
final_dir="$backup_root/$backup_stamp"
[[ ! -e "$final_dir" ]] || { echo "备份目录已存在。" >&2; exit 1; }
mv "$partial_dir" "$final_dir"
echo "备份完成：$final_dir"
echo "请另行复制到服务器之外的备份位置；本脚本不删除旧备份。"
