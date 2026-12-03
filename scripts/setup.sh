#!/usr/bin/env bash
# One-time local setup: creates .env with random secrets, installs deps, starts DB, migrates, seeds.
set -euo pipefail
cd "$(dirname "$0")/.."
if [ ! -f .env ]; then
  cp .env.example .env
  rnd() { openssl rand -base64 "$1" | tr -d '\n/+=' | cut -c1-"$2"; }
  sed -i "s|^MM_PG_ADMIN_PASSWORD=.*|MM_PG_ADMIN_PASSWORD=$(rnd 32 32)|" .env
  sed -i "s|^MM_DB_OWNER_PASSWORD=.*|MM_DB_OWNER_PASSWORD=$(rnd 32 32)|" .env
  sed -i "s|^MM_DB_APP_PASSWORD=.*|MM_DB_APP_PASSWORD=$(rnd 32 32)|" .env
  sed -i "s|^MM_MASTER_KEY=.*|MM_MASTER_KEY=$(openssl rand -base64 32)|" .env
  sed -i "s|^MM_PAYMENT_SIM_SECRET=.*|MM_PAYMENT_SIM_SECRET=$(rnd 48 40)|" .env
  sed -i "s|^MM_VOICE_TOKEN=.*|MM_VOICE_TOKEN=$(rnd 48 40)|" .env
  echo ".env created with random secrets"
fi
pnpm install
bash scripts/db.sh start
pnpm migrate
pnpm seed
echo "Setup complete. Run: pnpm dev"
