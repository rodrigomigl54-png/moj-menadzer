#!/usr/bin/env bash
# Starts the local voice service on 127.0.0.1:$MM_VOICE_PORT (default 4300).
set -euo pipefail
cd "$(dirname "$0")/../services/voice"
[ -x .venv/bin/python ] || { echo "Prvo pokrenite: bash scripts/voice-setup.sh"; exit 1; }
exec .venv/bin/python -m mm_voice.server
