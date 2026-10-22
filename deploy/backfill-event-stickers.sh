#!/usr/bin/env bash
set -Eeuo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
short_sha="${1:?缺少发布 SHA}"
[[ "$short_sha" =~ ^[0-9a-f]{7}$ ]] || { echo "发布 SHA 格式无效。" >&2; exit 1; }

echo "检查历史活动贴纸补发资格（活动 | 符合条件 | 已获得 | 待补发）"
preview="$(docker compose exec -T db psql -X -v ON_ERROR_STOP=1 -At -F '|' -U niuren -d niuren < scripts/sql/event-stickers/10-preview.sql)"
pending="$(awk -F '|' '{ total += $4 } END { printf "%.0f", total + 0 }' <<< "$preview")"
if [[ "$pending" == "0" ]]; then
  echo "没有待补发的活动贴纸。"
  exit 0
fi
printf '%s\n' "$preview"

umask 077
mkdir -p backups
backup_stamp="$(date -u +%Y%m%dT%H%M%SZ)"
backup_file="backups/pre-event-stickers-${short_sha}-${backup_stamp}.dump"
echo "待补发 $pending 张活动贴纸，先备份到 $backup_file"
docker compose exec -T db pg_dump -U niuren -d niuren --format=custom </dev/null > "$backup_file"
[[ -s "$backup_file" ]] || { echo "活动贴纸补发备份为空。" >&2; exit 1; }
docker compose exec -T db pg_restore --list < "$backup_file" >/dev/null
docker compose exec -T db psql -X -v ON_ERROR_STOP=1 -U niuren -d niuren < scripts/sql/event-stickers/20-apply.sql
