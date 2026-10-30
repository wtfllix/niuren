#!/usr/bin/env bash
set -euo pipefail

# Dedicated MySQL 8.0.46 server for /tmp-only community integration tests.
if [[ "$(uname -m)" != "x86_64" ]]; then
  echo "This test helper only supports x86_64 Linux." >&2
  exit 1
fi

runtime_dir="${COMMUNITY_MYSQL_RUNTIME_DIR:-/tmp/niuren-mysql-8.0.46}"
test_dir="${COMMUNITY_MYSQL_TEST_DIR:-/tmp/niuren-community-v1a-mysql}"
archive="/tmp/mysql-8.0.46-linux-x86_64-minimal.tar.xz"
deps_dir="/tmp/niuren-mysql-deps"
lib_dir="$deps_dir/usr/lib/x86_64-linux-gnu"
socket="$test_dir/mysql.sock"
pid_file="$test_dir/mysql.pid"
expected_md5="d8ec6c48d02e88759eef61c51a6da07d"

if [[ -S "$socket" ]]; then
  if [[ -f "$pid_file" ]] && kill -0 "$(cat "$pid_file")" 2>/dev/null; then
    echo "$socket"
    exit 0
  fi
  rm -f "$socket" "$pid_file"
fi

if [[ ! -x "$runtime_dir/bin/mysqld" ]]; then
  mkdir -p "$runtime_dir"
  if [[ ! -f "$archive" ]]; then
    curl -sS --fail --location \
      --output "$archive" \
      "https://cdn.mysql.com/Downloads/MySQL-8.0/mysql-8.0.46-linux-glibc2.17-x86_64-minimal.tar.xz"
  fi
  printf '%s  %s\n' "$expected_md5" "$archive" | md5sum -c -
  tar -xf "$archive" -C "$runtime_dir" --strip-components=1
fi

if [[ ! -f "$lib_dir/libaio.so.1t64" ]]; then
  mkdir -p "$deps_dir"
  (
    cd /tmp
    apt-get download libaio1t64
    dpkg-deb -x /tmp/libaio1t64_*_amd64.deb "$deps_dir"
  )
fi
ln -sf libaio.so.1t64 "$lib_dir/libaio.so.1"

mkdir -p "$test_dir/data"
if [[ ! -d "$test_dir/data/mysql" ]]; then
  env LD_LIBRARY_PATH="$lib_dir" \
    "$runtime_dir/bin/mysqld" --no-defaults --initialize-insecure \
    --basedir="$runtime_dir" --datadir="$test_dir/data"
fi

env LD_LIBRARY_PATH="$lib_dir" \
  "$runtime_dir/bin/mysqld" --no-defaults --daemonize \
  --basedir="$runtime_dir" --datadir="$test_dir/data" \
  --socket="$socket" --pid-file="$pid_file" \
  --log-error="$test_dir/mysql.err" \
  --skip-networking --mysqlx=OFF

for _ in {1..100}; do
  if [[ -S "$socket" ]]; then
    echo "$socket"
    exit 0
  fi
  sleep 0.2
done

echo "MySQL test socket did not become ready: $socket" >&2
exit 1
