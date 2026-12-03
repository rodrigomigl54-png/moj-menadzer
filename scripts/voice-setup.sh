#!/usr/bin/env bash
# Installs the local voice service into services/voice/.venv (PyPI only; no Hugging Face; nothing is uploaded).
set -euo pipefail
cd "$(dirname "$0")/../services/voice"
command -v espeak-ng >/dev/null || echo "UPOZORENJE: espeak-ng nije instaliran (sudo apt-get install espeak-ng) — TTS neće biti aktivan."
python3 -m venv .venv
.venv/bin/pip install -q -r requirements.txt
.venv/bin/pip install -q --no-deps silero-vad   # only the bundled MIT ONNX model is used
echo "Glasovni servis instaliran. Pokretanje: pnpm voice"
