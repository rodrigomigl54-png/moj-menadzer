#!/usr/bin/env bash
# Voice tests: (1) unit tests of the audio pipeline, (2) end-to-end WebRTC self-test through the API.
# Requires the API (:4000) running with seeded demo data. Starts its own voice service with short silence timers.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT/services/voice"
[ -x .venv/bin/python ] || { echo "Prvo pokrenite: bash scripts/voice-setup.sh"; exit 1; }
echo "== Jedinični testovi glasovnog pipeline-a =="
.venv/bin/python -m unittest discover -s tests -t . || UNIT_FAIL=1
PORT="${MM_VOICE_PORT:-4300}"
if (exec 3<>"/dev/tcp/127.0.0.1/$PORT") 2>/dev/null; then echo "Port $PORT je zauzet — zaustavite pokrenuti glasovni servis pre testa."; exit 1; fi
echo "== End-to-end WebRTC test =="
MM_VOICE_REPROMPT_S=5 MM_VOICE_HANGUP_S=12 .venv/bin/python -m mm_voice.server > "$ROOT/.local/voice-test.log" 2>&1 &
PID=$!; trap 'kill $PID 2>/dev/null' EXIT
for _ in $(seq 1 40); do (exec 3<>"/dev/tcp/127.0.0.1/$PORT") 2>/dev/null && break; sleep 0.25; done
.venv/bin/python selftest.py; E2E=$?
[ "${UNIT_FAIL:-0}" = 0 ] && [ "$E2E" = 0 ]
