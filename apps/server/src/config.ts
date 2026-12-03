import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

/** Minimal .env loader (no external dependency). Existing env vars win. */
function loadDotEnv() {
  const file = resolve(ROOT_DIR, '.env');
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^"(.*)"$/, '$1');
  }
}
loadDotEnv();

function req(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required environment variable ${name} (see .env.example)`);
  return v;
}

const isTest = process.env.MM_ENV === 'test' || process.env.VITEST === 'true';
const dbName = isTest ? (process.env.MM_DB_TEST_NAME ?? 'moj_menadzer_test') : (process.env.MM_DB_NAME ?? 'moj_menadzer');
const pgPort = Number(process.env.MM_PG_PORT ?? 54329);

export const config = {
  env: isTest ? 'test' : (process.env.NODE_ENV ?? 'development'),
  isTest,
  db: {
    host: '127.0.0.1',
    port: pgPort,
    database: dbName,
    ownerUser: 'mm_owner',
    ownerPassword: req('MM_DB_OWNER_PASSWORD'),
    appUser: 'mm_app',
    appPassword: req('MM_DB_APP_PASSWORD'),
  },
  masterKey: Buffer.from(req('MM_MASTER_KEY'), 'base64'),
  paymentSimSecret: req('MM_PAYMENT_SIM_SECRET'),
  voiceToken: req('MM_VOICE_TOKEN'),
  apiPort: Number(process.env.MM_API_PORT ?? 4000),
  sitesPort: Number(process.env.MM_SITES_PORT ?? 4100),
  voicePort: Number(process.env.MM_VOICE_PORT ?? 4300),
  webOrigin: process.env.MM_WEB_ORIGIN ?? 'http://localhost:5173',
  sitesOrigin: process.env.MM_SITES_ORIGIN ?? 'http://localhost:4100',
  /** Public origin of the API/app as the browser sees it (differs from localhost behind an HTTPS port-forwarding proxy such as Codespaces). */
  apiOrigin: process.env.MM_API_ORIGIN ?? `http://localhost:${Number(process.env.MM_API_PORT ?? 4000)}`,
  /** Set to e.g. "codespaces" for the online demo preview: shows a DEMO banner and explains transport limits. Never enables anything real. */
  preview: (process.env.MM_PREVIEW ?? '').trim(),
  ollamaUrl: process.env.MM_OLLAMA_URL ?? 'http://127.0.0.1:11434',
  storageDir: resolve(ROOT_DIR, process.env.MM_STORAGE_DIR ?? '.local/storage', isTest ? 'test' : ''),
  session: { ttlHours: 24 * 7, idleHours: 24, reauthMinutes: 15 },
};
if (config.masterKey.length !== 32) throw new Error('MM_MASTER_KEY must be 32 bytes, base64-encoded');
