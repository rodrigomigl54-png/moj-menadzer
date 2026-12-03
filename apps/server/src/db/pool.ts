import pg from 'pg';
import { config } from '../config.js';

// int8 → number (safe: amounts in minor units stay far below 2^53)
pg.types.setTypeParser(20, (v) => Number(v));
pg.types.setTypeParser(1700, (v) => Number(v));

export const appPool = new pg.Pool({
  host: config.db.host, port: config.db.port, database: config.db.database,
  user: config.db.appUser, password: config.db.appPassword, max: 10,
  statement_timeout: 15000, idleTimeoutMillis: 10000,
});

export function ownerPool() {
  return new pg.Pool({
    host: config.db.host, port: config.db.port, database: config.db.database,
    user: config.db.ownerUser, password: config.db.ownerPassword, max: 2,
  });
}

export type Db = pg.PoolClient;
