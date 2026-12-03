import { buildApp } from './app.js';
import { buildSiteHost } from './modules/sites/host.js';
import { startWorker, stopWorker } from './modules/jobs/jobs.js';
import { runAutomationsOnce } from './modules/automations/automations.js';
import { appPool } from './db/pool.js';
import { config } from './config.js';

const app = await buildApp();
const host = await buildSiteHost();
await app.listen({ host: '127.0.0.1', port: config.apiPort });
await host.listen({ host: '127.0.0.1', port: config.sitesPort });
startWorker(1000, [runAutomationsOnce]);
console.log(`Moj Menadžer API:   http://localhost:${config.apiPort}  (samo lokalno, 127.0.0.1)`);
console.log(`Host sajtova:       http://localhost:${config.sitesPort}  (lokalna simulacija objavljivanja)`);
const shutdown = async () => { stopWorker(); await app.close(); await host.close(); await appPool.end(); process.exit(0); };
process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);
