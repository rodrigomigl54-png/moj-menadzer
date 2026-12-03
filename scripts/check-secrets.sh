#!/usr/bin/env bash
# Fails if tracked files contain likely secrets or media/model files.
set -euo pipefail
cd "$(dirname "$0")/.."
fail=0
if git ls-files | grep -E '(^|/)\.env$|\.(mp3|wav|ogg|flac|m4a|mp4|mov|webm|onnx|gguf|safetensors|pem|key)$'; then echo "Forbidden file tracked"; fail=1; fi
if git grep -nIE '(sk-[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN (RSA |EC )?PRIVATE KEY-----|xox[baprs]-[A-Za-z0-9-]{10,}|ghp_[A-Za-z0-9]{30,})' -- . ':!scripts/check-secrets.sh'; then echo "Possible secret found"; fail=1; fi
[ "$fail" = 0 ] && echo "secret scan: OK"
exit $fail
