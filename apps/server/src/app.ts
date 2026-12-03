import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import formbody from '@fastify/formbody';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { config, ROOT_DIR } from './config.js';
import { AppError, forbidden } from './lib/errors.js';
import { authenticate, authRoutes } from './modules/auth/auth.js';
import { businessRoutes } from './modules/businesses/businesses.js';
import { brainRoutes } from './modules/brain/brain.js';
import { customerRoutes } from './modules/customers/customers.js';
import { inboxRoutes } from './modules/inbox/inbox.js';
import { connectorRoutes } from './modules/connectors/connectors.js';
import { governanceRoutes } from './modules/governance.js';
import { commerceRoutes, paymentSimRoutes } from './modules/commerce/commerce.js';
import { siteRoutes } from './modules/sites/sites.js';
import { automationRoutes } from './modules/automations/automations.js';
import { learningRoutes } from './modules/learning/learning.js';
import { marketingRoutes } from './modules/marketing/marketing.js';
import { reportRoutes } from './modules/reports/reports.js';
import { modelRoutes } from './modules/ai/models.js';
import { managerRoutes } from './modules/ai/manager.js';
import { voiceRoutes } from './modules/voice/voice.js';

const ALLOWED_ORIGINS = () => new Set([config.webOrigin, config.apiOrigin, `http://localhost:${config.apiPort}`, `http://127.0.0.1:${config.apiPort}`, 'http://localhost:5173', 'http://127.0.0.1:5173']);
const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.woff2': 'font/woff2' };

export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({ logger: config.isTest ? false : { level: 'warn' }, bodyLimit: 1024 * 1024, trustProxy: false });
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => {
    (req as any).rawBody = body;
    if (!body) return done(null, {});
    try { done(null, JSON.parse(body as string)); } catch { const e: any = new AppError(400, 'bad_json', 'Neispravan JSON.'); done(e); }
  });
  await app.register(cookie);
  await app.register(multipart, { limits: { fileSize: 5 * 1024 * 1024 + 1, files: 1, fields: 5 } });
  await app.register(formbody, { bodyLimit: 4096 });

  app.addHook('onRequest', async (req) => {
    const url = req.url;
    const unsafe = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
    if (unsafe && url.startsWith('/api/') && !url.startsWith('/api/webhooks/') && !url.startsWith('/api/internal/')) {
      // CSRF defence: custom header (not settable cross-site without CORS preflight, which we never grant) + Origin check.
      if (req.headers['x-mm-csrf'] !== '1') throw forbidden('Nedostaje zaštitno zaglavlje zahteva (CSRF).');
      const origin = req.headers.origin;
      if (origin && !ALLOWED_ORIGINS().has(origin)) throw forbidden('Zahtev sa nedozvoljenog izvora.');
    }
    if (url.startsWith('/api/')) await authenticate(req);
  });
  app.addHook('onSend', async (req, reply, payload) => {
    reply.header('x-content-type-options', 'nosniff').header('referrer-policy', 'same-origin').header('x-frame-options', 'SAMEORIGIN');
    if (req.url.startsWith('/api/')) reply.header('cache-control', 'no-store');
    if (!reply.getHeader('content-security-policy')) reply.header('content-security-policy', "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; connect-src 'self'; frame-src 'self'; frame-ancestors 'self'; base-uri 'none'; object-src 'none'; form-action 'self'");
    return payload;
  });
  app.setErrorHandler((err, req, reply) => {
    if (err instanceof AppError) return reply.code(err.status).send({ error: err.code, message: err.message, details: err.details });
    const sc = (err as any).statusCode;
    if (sc && sc >= 400 && sc < 500) return reply.code(sc).send({ error: (err as any).code ?? 'bad_request', message: sc === 413 ? 'Zahtev je prevelik.' : 'Neispravan zahtev.' });
    req.log.error(err);
    if (!config.isTest) console.error('[api]', err);
    return reply.code(500).send({ error: 'internal', message: 'Došlo je do greške na serveru. Detalji su zabeleženi.' });
  });

  app.get('/api/health', async () => ({ ok: true, mode: config.preview ? 'online-preview' : 'local-mvp', preview: config.preview || null, syntheticDataOnly: true, time: new Date().toISOString() }));
  for (const r of [authRoutes, businessRoutes, brainRoutes, customerRoutes, inboxRoutes, connectorRoutes, governanceRoutes, commerceRoutes, paymentSimRoutes, siteRoutes,
    automationRoutes, learningRoutes, marketingRoutes, reportRoutes, modelRoutes, managerRoutes, voiceRoutes]) r(app);

  // Serve the built owner UI (production-like local run). In development Vite serves it and proxies /api.
  const dist = resolve(ROOT_DIR, 'apps/web/dist');
  app.setNotFoundHandler(async (req, reply) => {
    if (req.url.startsWith('/api/') || req.method !== 'GET' || !existsSync(dist)) return reply.code(404).send({ error: 'not_found', message: 'Nije pronađeno.' });
    const clean = decodeURIComponent(req.url.split('?')[0]).replace(/\\/g, '/');
    const file = resolve(dist, '.' + clean);
    const target = file.startsWith(dist) && extname(file) && existsSync(file) ? file : resolve(dist, 'index.html');
    return reply.type(MIME[extname(target)] ?? 'application/octet-stream').send(await readFile(target));
  });
  return app;
}
