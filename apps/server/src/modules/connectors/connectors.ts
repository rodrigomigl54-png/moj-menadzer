import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { withTenant } from '../../db/tenant.js';
import { parse, tenantOf } from '../../lib/http.js';
import { notFound, badRequest } from '../../lib/errors.js';
import { audit } from '../audit.js';
import { CONNECTORS, connectorByKey } from './catalog.js';
import { requestAction } from '../policy/gateway.js';

/** Synthetic Shopify-shaped catalogue used by the simulator import (no network). */
const SHOPIFY_SIM_PRODUCTS = [
  { title: 'Sintetička majica (Shopify sim)', handle: 'sim-majica', price: '1990.00', inventory: 12 },
  { title: 'Sintetička šolja (Shopify sim)', handle: 'sim-solja', price: '890.00', inventory: 30 },
];

export function connectorRoutes(app: FastifyInstance) {
  app.get('/api/connectors', async () => CONNECTORS);
  app.get('/api/b/:businessId/integrations', async (req) => withTenant(tenantOf(req), async (db) => {
    const rows = (await db.query('SELECT id, connector_key, mode, enabled, status, health, sim_config, created_at FROM integrations')).rows;
    const stats = (await db.query(`SELECT v.channel, count(*) FILTER (WHERE m.direction = 'inbound')::int AS inbound, count(*) FILTER (WHERE m.direction = 'outbound')::int AS outbound,
      count(*) FILTER (WHERE m.delivery_status = 'failed')::int AS failed FROM messages m JOIN conversations v ON v.id = m.conversation_id GROUP BY v.channel`)).rows;
    return CONNECTORS.map((c) => {
      const i = rows.find((r) => r.connector_key === c.key);
      return { ...c, integration: i ?? null, stats: stats.filter((s) => s.channel === c.key || (c.channels ?? []).includes(s.channel)),
        webhookPath: i && c.status !== 'documented_only' ? `/api/webhooks/sim/${i.id}` : null };
    });
  }));
  app.patch('/api/b/:businessId/integrations/:key', async (req) => {
    const t = tenantOf(req);
    const { key } = parse(z.object({ businessId: z.string(), key: z.string().max(40) }), req.params);
    const b = parse(z.object({ enabled: z.boolean().optional(), simConfig: z.object({ failNext: z.number().int().min(0).max(10).optional(), offline: z.boolean().optional() }).optional() }), req.body);
    if (!connectorByKey(key)) throw notFound('Konektor');
    return withTenant(t, async (db) => {
      const r = await db.query(`UPDATE integrations SET enabled = coalesce($2, enabled), sim_config = sim_config || coalesce($3::jsonb, '{}'::jsonb),
        status = CASE WHEN coalesce($2, enabled) THEN (CASE WHEN mode = 'local' THEN 'active_local' ELSE 'connected_simulated' END) ELSE 'disabled' END WHERE connector_key = $1 RETURNING id`,
        [key, b.enabled ?? null, b.simConfig ? JSON.stringify(b.simConfig) : null]);
      if (!r.rowCount) throw badRequest('Ovaj konektor je samo dokumentovan i ne može se uključiti u MVP-u.');
      await audit(db, { businessId: t.businessId, ownerId: t.ownerId, actorType: 'owner', actorId: t.ownerId, eventType: 'integration.updated', subjectType: 'integration', subjectId: key, data: b });
      return { ok: true };
    });
  });
  app.post('/api/b/:businessId/integrations/:key/health', async (req) => {
    const t = tenantOf(req);
    const { key } = parse(z.object({ businessId: z.string(), key: z.string().max(40) }), req.params);
    return withTenant(t, async (db) => {
      const i = (await db.query('SELECT id, enabled, sim_config, mode FROM integrations WHERE connector_key = $1', [key])).rows[0];
      if (!i) throw notFound('Integracija');
      const health = { checkedAt: new Date().toISOString(), ok: i.enabled && !i.sim_config?.offline, note: i.mode === 'simulator' ? 'Provera simulatora — stvarni nalog nije povezan.' : 'Lokalni modul.' };
      await db.query('UPDATE integrations SET health = $2 WHERE id = $1', [i.id, JSON.stringify(health)]);
      return health;
    });
  });
  /** Shopify simulator import: products go through the gateway like any agent action. */
  app.post('/api/b/:businessId/integrations/shopify/import', async (req) => {
    const t = tenantOf(req);
    return withTenant(t, async (db) => {
      const i = (await db.query("SELECT enabled FROM integrations WHERE connector_key = 'shopify'")).rows[0];
      if (!i?.enabled) throw badRequest('Shopify simulator je isključen.');
      const outcomes = [];
      for (const p of SHOPIFY_SIM_PRODUCTS) {
        outcomes.push(await requestAction(db, t, { actor: { type: 'owner', id: t.ownerId! }, actionType: 'product.upsert', idempotencyKey: `shopify-sim:${p.handle}`,
          params: { kind: 'physical', name: p.title, slug: p.handle, priceMinor: Math.round(Number(p.price) * 100), initialStock: p.inventory, description: 'Uvezeno iz Shopify simulatora (sintetički podaci).' } }));
      }
      return { imported: outcomes.filter((o) => o.status === 'succeeded').length, outcomes };
    });
  });
}
