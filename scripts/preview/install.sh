#!/usr/bin/env bash
# One-time installation for the ONLINE DEMO PREVIEW (GitHub Codespaces) and for CI.
# Installs only free/open-source packages from apt, npm and PyPI. No Hugging Face. Synthetic demo data only.
set -euo pipefail
cd "$(dirname "$0")/../.."
log() { echo "[preview-install] $*"; }
SUDO=""; [ "$(id -u)" = 0 ] || SUDO="sudo"

pkgs=()
ls /usr/lib/postgresql/*/bin/initdb >/dev/null 2>&1 || command -v initdb >/dev/null || pkgs+=(postgresql)
command -v espeak-ng >/dev/null || pkgs+=(espeak-ng)
command -v openssl >/dev/null || pkgs+=(openssl)
command -v curl >/dev/null || pkgs+=(curl)
command -v pkill >/dev/null || pkgs+=(procps)
command -v python3 >/dev/null || pkgs+=(python3)
{ command -v python3 >/dev/null && python3 -c 'import ensurepip' >/dev/null 2>&1; } || pkgs+=(python3-venv)
if [ ${#pkgs[@]} -gt 0 ]; then
  log "apt: ${pkgs[*]}"
  $SUDO apt-get update -qq
  $SUDO env DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends "${pkgs[@]}" >/dev/null
fi
# The distro package may start its own cluster on 5432; the app uses its own instance on 127.0.0.1:54329.
$SUDO service postgresql stop >/dev/null 2>&1 || true

command -v pnpm >/dev/null || { log "pnpm"; npm install -g --silent pnpm@10.28.0; }

log "aplikacija: .env sa nasumičnim tajnama, zavisnosti, baza, migracije, demo podaci"
bash scripts/setup.sh
log "glasovni servis (PyPI)"
bash scripts/voice-setup.sh || log "UPOZORENJE: glasovni servis nije instaliran — aplikacija radi i bez njega"
log "izgradnja aplikacije"
pnpm build >/dev/null
touch .local/preview-installed
log "gotovo"
