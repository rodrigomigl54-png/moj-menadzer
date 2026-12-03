/** Test DB (moj_menadzer_test — never the dev DB): apply migrations, then wipe all data. Only synthetic data is created by tests. */
process.env.MM_ENV = 'test';

export default async function setup() {
  const { config } = await import('../src/config.js');
  if (!config.isTest || !config.db.database.endsWith('_test')) throw new Error(`Refusing to run tests against ${config.db.database}`);
  const { migrate } = await import('../src/db/migrate.js');
  await migrate(false);
  const { ownerPool } = await import('../src/db/pool.js');
  const pool = ownerPool();
  const tables = (await pool.query("SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'schema_migrations'")).rows.map((r) => `"${r.tablename}"`);
  if (tables.length) await pool.query(`TRUNCATE ${tables.join(', ')} RESTART IDENTITY CASCADE`);
  await pool.end();
}
