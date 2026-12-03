#!/usr/bin/env bash
# Starts the ONLINE DEMO PREVIEW. Runs on every Codespace start (postStartCommand) and in CI.
#  - pulls approved changes from the same GitHub branch (fast-forward only, never overwrites local edits)
#  - derives the public HTTPS origins of the forwarded ports inside GitHub Codespaces
#  - starts API (:4000), site host (:4100) and the voice service (:4300) in the background
set -euo pipefail
cd "$(dirname "$0")/../.."
log() { echo "[preview] $*"; }
mkdir -p .local

if [ "${MM_PREVIEW_AUTOUPDATE:-1}" = 1 ] && git rev-parse --abbrev-ref HEAD >/dev/null 2>&1 && git diff --quiet && git diff --cached --quiet; then
  git pull --ff-only -q 2>/dev/null && log "ažurirano sa GitHub-a: $(git log -1 --format='%h %s')" || log "ažuriranje preskočeno (nema mreže ili lokalnih izmena)"
fi
[ -f .local/preview-installed ] || bash scripts/preview/install.sh
pnpm install --frozen-lockfile --silent >/dev/null 2>&1 || pnpm install --silent

if [ -n "${CODESPACE_NAME:-}" ]; then
  dom="${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-app.github.dev}"
  export MM_PREVIEW=codespaces
  export MM_WEB_ORIGIN="https://${CODESPACE_NAME}-4000.${dom}" MM_API_ORIGIN="https://${CODESPACE_NAME}-4000.${dom}" MM_SITES_ORIGIN="https://${CODESPACE_NAME}-4100.${dom}"
else
  export MM_PREVIEW="${MM_PREVIEW:-ci}"
  export MM_WEB_ORIGIN="${MM_WEB_ORIGIN:-http://localhost:4000}" MM_API_ORIGIN="${MM_API_ORIGIN:-http://localhost:4000}" MM_SITES_ORIGIN="${MM_SITES_ORIGIN:-http://localhost:4100}"
fi

bash scripts/db.sh start
pnpm migrate >/dev/null
pnpm build >/dev/null

pkill -f "src/main.ts" 2>/dev/null || true; pkill -f "mm_voice" 2>/dev/null || true; sleep 1
setsid nohup pnpm start > .local/server.log 2>&1 < /dev/null &
if [ -x services/voice/.venv/bin/python ]; then setsid nohup bash scripts/voice.sh > .local/voice.log 2>&1 < /dev/null & fi

for _ in $(seq 1 60); do curl -sf http://127.0.0.1:4000/api/health >/dev/null && break; sleep 1; done
curl -sf http://127.0.0.1:4000/api/health >/dev/null || { log "GREŠKA: API se nije pokrenuo — vidi .local/server.log"; tail -20 .local/server.log; exit 1; }
log "API radi. Aplikacija: ${MM_WEB_ORIGIN}   Sajtovi: ${MM_SITES_ORIGIN}/s/salon-lavanda/"
log "Demo nalog (samo za ovo demo okruženje): demo@mojmenadzer.local / Demo-lozinka-2026!"
