import { readdirSync, readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ownerPool } from './pool.js';

const dir = resolve(dirname(fileURLToPath(import.meta.url)), 'migrations');

export async function migrate(log = true) {
  const pool = ownerPool();
  const c = await pool.connect();
  try {
    await c.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
    const done = new Set((await c.query('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
      if (done.has(f)) continue;
      await c.query('BEGIN');
      try {
        await c.query(readFileSync(resolve(dir, f), 'utf8'));
        await c.query('INSERT INTO schema_migrations(name) VALUES ($1)', [f]);
        await c.query('COMMIT');
        if (log) console.log(`applied ${f}`);
      } catch (e) { await c.query('ROLLBACK'); throw e; }
    }
  } finally { c.release(); await pool.end(); }
}

if (process.argv[1] && process.argv[1].endsWith('migrate.ts')) {
  migrate().then(() => console.log('migrations up to date')).catch((e) => { console.error(e); process.exit(1); });
}
