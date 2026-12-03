#!/usr/bin/env bash
# Local PostgreSQL 16 without Docker: data in .local/pgdata, listens on 127.0.0.1 only.
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; [ -f .env ] && source .env; set +a
PORT="${MM_PG_PORT:-54329}"
DATA="$PWD/.local/pgdata"; SOCK="$PWD/.local/pgsock"; LOG="$PWD/.local/postgres.log"
# Unix socket paths are limited to 107 bytes; deep checkouts fall back to a short per-checkout directory in /tmp.
[ ${#SOCK} -le 90 ] || SOCK="/tmp/mm-pgsock-$(printf %s "$PWD" | md5sum | cut -c1-10)"
PGBIN="$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)"
[ -x "$PGBIN/initdb" ] || PGBIN="$(dirname "$(command -v initdb)")"
as_pg() { if [ "$(id -u)" = "0" ]; then runuser -u postgres -- "$@"; else "$@"; fi; }
psql_admin() { PGPASSWORD="$MM_PG_ADMIN_PASSWORD" psql -h 127.0.0.1 -p "$PORT" -U mm_admin -v ON_ERROR_STOP=1 "$@"; }

init() {
  mkdir -p "$DATA" "$SOCK" && touch "$LOG"
  if [ "$(id -u)" = "0" ]; then chown -R postgres "$DATA" "$SOCK" "$LOG"; chmod 755 "$PWD/.local"; fi
  local pw; pw="$(mktemp)"; echo "$MM_PG_ADMIN_PASSWORD" > "$pw"; [ "$(id -u)" = "0" ] && chown postgres "$pw"
  as_pg "$PGBIN/initdb" -D "$DATA" -U mm_admin --pwfile="$pw" --auth-local=scram-sha-256 --auth-host=scram-sha-256 --encoding=UTF8 --locale=C.UTF-8 >/dev/null
  rm -f "$pw"
}
start() {
  [ -f "$DATA/PG_VERSION" ] || init
  mkdir -p "$SOCK"; [ "$(id -u)" = "0" ] && chown postgres "$SOCK"
  if as_pg "$PGBIN/pg_ctl" -D "$DATA" status >/dev/null 2>&1; then echo "postgres already running on $PORT"; else
    as_pg "$PGBIN/pg_ctl" -D "$DATA" -l "$LOG" -w -o "-p $PORT -k $SOCK -c listen_addresses=127.0.0.1" start >/dev/null
    echo "postgres started on 127.0.0.1:$PORT"
  fi
  bootstrap
}
bootstrap() {
  psql_admin -d postgres -q <<SQL
DO \$\$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='mm_owner') THEN CREATE ROLE mm_owner LOGIN PASSWORD '${MM_DB_OWNER_PASSWORD}'; END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='mm_app') THEN CREATE ROLE mm_app LOGIN PASSWORD '${MM_DB_APP_PASSWORD}' NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE; END IF;
END \$\$;
SQL
  for db in "$MM_DB_NAME" "$MM_DB_TEST_NAME"; do
    if ! psql_admin -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='$db'" | grep -q 1; then
      psql_admin -d postgres -q -c "CREATE DATABASE $db OWNER mm_owner"
      psql_admin -d "$db" -q -c "REVOKE ALL ON SCHEMA public FROM PUBLIC; GRANT USAGE ON SCHEMA public TO mm_app; CREATE EXTENSION IF NOT EXISTS pgcrypto;"
      echo "database $db created"
    fi
  done
}
stop() { as_pg "$PGBIN/pg_ctl" -D "$DATA" -m fast stop || true; }
reset() { stop; rm -rf "$DATA"; start; }
"${1:-start}"
