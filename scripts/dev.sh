#!/usr/bin/env bash
# Local development: Postgres + API (watch) + sites host + voice service (if installed) + Vite dev server.
# Everything binds to 127.0.0.1 / localhost. Ctrl+C stops all processes started here.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f .env ] || { echo "Nema .env — prvo pokrenite: bash scripts/setup.sh"; exit 1; }
mkdir -p .local
bash scripts/db.sh start
pnpm migrate
pids=()
stopped=0
cleanup() { [ "$stopped" = 1 ] && return; stopped=1; echo; echo "Zaustavljam…"; for p in "${pids[@]}"; do kill -TERM -- "-$p" 2>/dev/null || kill "$p" 2>/dev/null || true; done; wait 2>/dev/null || true; }
trap cleanup EXIT INT TERM
setsid bash -c 'cd apps/server && exec npx tsx watch src/main.ts' & pids+=($!)
if [ -x services/voice/.venv/bin/python ]; then
  setsid bash scripts/voice.sh > .local/voice.log 2>&1 & pids+=($!)
  echo "Glasovni servis: http://127.0.0.1:4300 (log: .local/voice.log)"
else
  echo "Glasovni servis nije instaliran (opciono): pnpm voice:setup"
fi
setsid bash -c 'cd apps/web && exec npx vite' & pids+=($!)
cat <<MSG

  Aplikacija (dev, hot reload): http://localhost:5173
  API + izgrađena aplikacija:   http://localhost:4000   (posle: pnpm build)
  Lokalni host sajtova:         http://localhost:4100/s/<slug>/
  Demo nalog: demo@mojmenadzer.local / Demo-lozinka-2026!   (sintetički, samo lokalno)

MSG
wait
