import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Db } from '../../db/pool.js';
import { withTenant } from '../../db/tenant.js';
import { parse, tenantOf, idParams, recentAuth } from '../../lib/http.js';
import { notFound } from '../../lib/errors.js';
import { audit } from '../audit.js';
import { registerExecutor, requestAction, type Tenant } from '../policy/gateway.js';
import { CHANNELS } from '../connectors/catalog.js';
import { recordConsent } from './consent.js';

const customerFields = z.object({
  name: z.string().trim().min(1).max(160), email: z.string().trim().toLowerCase().email().max(254).optional().nullable(),
  phone: z.string().trim().regex(/^[+0-9 ()\/-]{6,25}$/, 'Neispravan telefon').optional().nullable(),
  status: z.enum(['lead', 'active', 'vip', 'inactive', 'blocked']).optional(), tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  notes: z.string().max(4000).optional(),
});

/** Segment definitions (deterministic SQL predicates — no profiling of sensitive traits). */
export const SEGMENTS: Record<string, { sr: string; where: string }> = {
  all: { sr: 'Svi kupci', where: 'true' },
  new_30d: { sr: 'Novi (30 dana)', where: "c.created_at > now() - interval '30 days'" },
  repeat: { sr: 'Ponovni kupci (2+ porudžbine)', where: "(SELECT count(*) FROM orders o WHERE o.customer_id = c.id AND o.status NOT IN ('cancelled','awaiting_payment')) >= 2" },
  vip: { sr: 'VIP', where: "c.status = 'vip'" },
  inactive_60d: { sr: 'Neaktivni 60+ dana', where: "c.last_activity_at < now() - interval '60 days'" },
  leads: { sr: 'Potencijalni (bez kupovine)', where: "c.status = 'lead'" },
  open_conversation: { sr: 'Čekaju odgovor', where: "EXISTS (SELECT 1 FROM conversations v WHERE v.customer_id = c.id AND v.status IN ('open','waiting_owner'))" },
  marketing_ok: { sr: 'Saglasni za promocije', where: "(SELECT s.state FROM consents s WHERE s.customer_id = c.id AND s.purpose = 'marketing' ORDER BY s.recorded_at DESC, s.id DESC LIMIT 1) = 'granted'" },
};

export async function segmentCustomers(db: Db, key: string, limit = 500) {
  const s = SEGMENTS[key] ?? SEGMENTS.all;
  return (await db.query(`SELECT c.id, c.name, c.email, c.phone, c.status, c.tags, c.last_activity_at FROM customers c WHERE ${s.where} ORDER BY c.last_activity_at DESC LIMIT $1`, [limit])).rows;
}

export async function findOrCreateCustomer(db: Db, businessId: string, channel: string, externalId: string, name: string, extra: { email?: string | null; phone?: string | null } = {}) {
  const ident = (await db.query('SELECT customer_id FROM customer_identities WHERE channel = $1 AND external_id = $2', [channel, externalId])).rows[0];
  if (ident) {
    await db.query('UPDATE customers SET last_activity_at = now() WHERE id = $1', [ident.customer_id]);
    return { id: ident.customer_id as string, created: false };
  }
  let id: string | undefined;
  if (extra.email) id = (await db.query('SELECT id FROM customers WHERE email = $1 LIMIT 1', [extra.email.toLowerCase()])).rows[0]?.id;
  if (!id && extra.phone) id = (await db.query('SELECT id FROM customers WHERE phone = $1 LIMIT 1', [extra.phone])).rows[0]?.id;
  const created = !id;
  if (!id) id = (await db.query('INSERT INTO customers(business_id, name, email, phone) VALUES ($1,$2,$3,$4) RETURNING id',
    [businessId, name.slice(0, 160) || 'Nepoznat kupac', extra.email?.toLowerCase() ?? null, extra.phone ?? null])).rows[0].id;
  await db.query('INSERT INTO customer_identities(business_id, customer_id, channel, external_id) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING', [businessId, id, channel, externalId.slice(0, 200)]);
  if (created) await db.query("INSERT INTO events(business_id, type, data) VALUES ($1,'customer.created',$2)", [businessId, JSON.stringify({ customerId: id, channel })]);
  return { id: id!, created };
}

registerExecutor('customer.upsert', {
  schema: customerFields.extend({ id: z.string().uuid().optional() }),
  async execute(db, t, p) {
    if (p.id) {
      const r = await db.query(`UPDATE customers SET name = $2, email = coalesce($3, email), phone = coalesce($4, phone), status = coalesce($5, status),
        tags = coalesce($6, tags), notes = coalesce($7, notes), updated_at = now() WHERE id = $1 RETURNING id`,
        [p.id, p.name, p.email ?? null, p.phone ?? null, p.status ?? null, p.tags ?? null, p.notes ?? null]);
      if (!r.rowCount) throw notFound('Kupac');
      return { verified: true, summary: `Kupac "${p.name}" ažuriran.`, data: { customerId: p.id } };
    }
    const r = await db.query('INSERT INTO customers(business_id, name, email, phone, status, tags, notes) VALUES ($1,$2,$3,$4,coalesce($5,\'lead\'),coalesce($6,\'{}\'),coalesce($7,\'\')) RETURNING id',
      [t.businessId, p.name, p.email ?? null, p.phone ?? null, p.status ?? null, p.tags ?? null, p.notes ?? null]);
    await db.query("INSERT INTO events(business_id, type, data) VALUES ($1,'customer.created',$2)", [t.businessId, JSON.stringify({ customerId: r.rows[0].id, channel: 'manual' })]);
    return { verified: true, summary: `Kupac "${p.name}" dodat.`, data: { customerId: r.rows[0].id } };
  },
});

registerExecutor('customer.delete', {
  schema: z.object({ id: z.string().uuid() }),
  async execute(db, t, p) {
    const r = await db.query('DELETE FROM customers WHERE id = $1 RETURNING id', [p.id]);
    if (!r.rowCount) throw notFound('Kupac');
    const still = await db.query('SELECT 1 FROM customers WHERE id = $1', [p.id]);
    return { verified: still.rowCount === 0, summary: 'Kupac i povezani razgovori, saglasnosti i follow-up zadaci su obrisani. Narudžbine ostaju (zakonska evidencija) bez veze sa kupcem.' };
  },
});

registerExecutor('followup.create', {
  schema: z.object({ customerId: z.string().uuid().optional().nullable(), title: z.string().trim().min(2).max(200), dueAt: z.string().datetime().optional() }),
  async execute(db, t, p) {
    const r = await db.query('INSERT INTO followups(business_id, customer_id, title, due_at) VALUES ($1,$2,$3,$4) RETURNING id', [t.businessId, p.customerId ?? null, p.title, p.dueAt ?? null]);
    return { verified: true, summary: `Follow-up: ${p.title}`, data: { followupId: r.rows[0].id } };
  },
});

registerExecutor('task.create', {
  schema: z.object({ title: z.string().trim().min(2).max(200), detail: z.string().max(4000).default(''), kind: z.enum(['recommendation', 'warning', 'todo', 'incident']).default('todo'),
    severity: z.enum(['info', 'warning', 'critical']).default('info'), refType: z.string().max(40).optional(), refId: z.string().max(80).optional() }),
  async execute(db, t, p) {
    const r = await db.query('INSERT INTO tasks(business_id, kind, title, detail, severity, ref_type, ref_id) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id',
      [t.businessId, p.kind, p.title, p.detail, p.severity, p.refType ?? null, p.refId ?? null]);
    return { verified: true, summary: `Zadatak: ${p.title}`, data: { taskId: r.rows[0].id } };
  },
});

registerExecutor('inquiry.create', {
  schema: z.object({ name: z.string().trim().min(1).max(160), contact: z.string().trim().min(3).max(254), message: z.string().trim().min(1).max(2000), channel: z.enum(['web_form', 'web_chat', 'web_voice']), consentMarketing: z.boolean().default(false) }),
  async execute(db, t, p) {
    const email = p.contact.includes('@') ? p.contact.toLowerCase() : null;
    const phone = email ? null : p.contact;
    const { id: customerId } = await findOrCreateCustomer(db, t.businessId, p.channel, email ?? phone ?? p.contact, p.name, { email, phone });
    const conv = (await db.query("INSERT INTO conversations(business_id, customer_id, channel, status, subject, last_inbound_at) VALUES ($1,$2,$3,'waiting_owner',$4, now()) RETURNING id",
      [t.businessId, customerId, p.channel, p.message.slice(0, 80)])).rows[0];
    await db.query("INSERT INTO messages(business_id, conversation_id, direction, author, body, message_type) VALUES ($1,$2,'inbound','customer',$3,'customer_requested')", [t.businessId, conv.id, p.message]);
    await recordConsent(db, t.businessId, customerId, 'all', 'support', 'granted', p.channel, 'Kupac je poslao upit i ostavio kontakt.');
    if (p.consentMarketing) await recordConsent(db, t.businessId, customerId, 'email', 'marketing', 'granted', p.channel, 'Označeno polje za saglasnost u formi.');
    await db.query("INSERT INTO tasks(business_id, kind, title, detail, severity, ref_type, ref_id) VALUES ($1,'todo',$2,$3,'info','conversation',$4)",
      [t.businessId, `Novi upit: ${p.name}`, p.message.slice(0, 300), conv.id]);
    await db.query("INSERT INTO events(business_id, type, data) VALUES ($1,'message.received',$2)", [t.businessId, JSON.stringify({ conversationId: conv.id, channel: p.channel, customerId })]);
    return { verified: true, summary: 'Upit je primljen i prosleđen vlasniku.', data: { conversationId: conv.id, customerId } };
  },
});

export function customerRoutes(app: FastifyInstance) {
  app.get('/api/b/:businessId/customers', async (req) => {
    const q = parse(z.object({ segment: z.string().max(40).default('all'), q: z.string().max(100).optional() }), req.query);
    return withTenant(tenantOf(req), async (db) => {
      const rows = await segmentCustomers(db, q.segment);
      const needle = q.q?.toLowerCase();
      return { segments: Object.entries(SEGMENTS).map(([key, s]) => ({ key, sr: s.sr })), customers: needle ? rows.filter((r) => `${r.name} ${r.email ?? ''} ${r.phone ?? ''}`.toLowerCase().includes(needle)) : rows };
    });
  });
  app.get('/api/b/:businessId/customers/:id', async (req) => {
    const { id } = parse(idParams, req.params);
    return withTenant(tenantOf(req), async (db) => {
      const c = (await db.query('SELECT * FROM customers WHERE id = $1', [id])).rows[0];
      if (!c) throw notFound('Kupac');
      return {
        ...c,
        identities: (await db.query('SELECT channel, external_id FROM customer_identities WHERE customer_id = $1', [id])).rows,
        consents: (await db.query('SELECT channel, purpose, state, source, evidence, recorded_at FROM consents WHERE customer_id = $1 ORDER BY recorded_at DESC', [id])).rows,
        orders: (await db.query('SELECT id, number, status, total_minor, currency, created_at FROM orders WHERE customer_id = $1 ORDER BY created_at DESC', [id])).rows,
        conversations: (await db.query('SELECT id, channel, status, subject, last_message_at FROM conversations WHERE customer_id = $1 ORDER BY last_message_at DESC', [id])).rows,
        followups: (await db.query('SELECT * FROM followups WHERE customer_id = $1 ORDER BY created_at DESC', [id])).rows,
      };
    });
  });
  app.post('/api/b/:businessId/customers', async (req) => {
    const t = tenantOf(req);
    const b = parse(customerFields, req.body);
    return withTenant(t, (db) => requestAction(db, t, { actor: { type: 'owner', id: t.ownerId! }, actionType: 'customer.upsert', params: b }));
  });
  app.patch('/api/b/:businessId/customers/:id', async (req) => {
    const t = tenantOf(req); const { id } = parse(idParams, req.params);
    const b = parse(customerFields.partial(), req.body);
    return withTenant(t, async (db) => {
      const cur = (await db.query('SELECT name FROM customers WHERE id = $1', [id])).rows[0];
      if (!cur) throw notFound('Kupac');
      return requestAction(db, t, { actor: { type: 'owner', id: t.ownerId! }, actionType: 'customer.upsert', params: { ...b, name: b.name ?? cur.name, id } });
    });
  });
  app.delete('/api/b/:businessId/customers/:id', async (req) => {
    const t = tenantOf(req); const { id } = parse(idParams, req.params);
    return withTenant(t, (db) => requestAction(db, t, { actor: { type: 'owner', id: t.ownerId! }, actionType: 'customer.delete', params: { id }, recentAuth: recentAuth(req) }));
  });
  app.post('/api/b/:businessId/customers/:id/consents', async (req) => {
    const t = tenantOf(req); const { id } = parse(idParams, req.params);
    const b = parse(z.object({ channel: z.enum([...CHANNELS, 'all'] as [string, ...string[]]), purpose: z.enum(['transactional', 'support', 'marketing']), state: z.enum(['granted', 'withdrawn']), evidence: z.string().trim().min(3).max(500) }), req.body);
    return withTenant(t, async (db) => {
      if (!(await db.query('SELECT 1 FROM customers WHERE id = $1', [id])).rowCount) throw notFound('Kupac');
      await recordConsent(db, t.businessId, id, b.channel, b.purpose, b.state, 'owner', b.evidence);
      await audit(db, { businessId: t.businessId, ownerId: t.ownerId, actorType: 'owner', actorId: t.ownerId, eventType: `consent.${b.state}`, subjectType: 'customer', subjectId: id, data: { channel: b.channel, purpose: b.purpose } });
      return { ok: true };
    });
  });
  app.get('/api/b/:businessId/followups', async (req) => withTenant(tenantOf(req), async (db) =>
    (await db.query("SELECT f.*, c.name AS customer_name FROM followups f LEFT JOIN customers c ON c.id = f.customer_id ORDER BY f.status = 'open' DESC, f.due_at NULLS LAST")).rows));
  app.post('/api/b/:businessId/followups', async (req) => {
    const t = tenantOf(req);
    const b = parse(z.object({ customerId: z.string().uuid().optional(), title: z.string().min(2).max(200), dueAt: z.string().datetime().optional() }), req.body);
    return withTenant(t, (db) => requestAction(db, t, { actor: { type: 'owner', id: t.ownerId! }, actionType: 'followup.create', params: b }));
  });
  app.patch('/api/b/:businessId/followups/:id', async (req) => {
    const t = tenantOf(req); const { id } = parse(idParams, req.params);
    const b = parse(z.object({ status: z.enum(['open', 'done', 'cancelled']) }), req.body);
    return withTenant(t, async (db) => { const r = await db.query('UPDATE followups SET status = $2 WHERE id = $1', [id, b.status]); if (!r.rowCount) throw notFound('Follow-up'); return { ok: true }; });
  });
}
