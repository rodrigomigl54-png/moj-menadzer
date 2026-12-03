import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Db } from '../../db/pool.js';
import { withTenant, withGlobal } from '../../db/tenant.js';
import { parse, tenantOf, idParams, rateLimit } from '../../lib/http.js';
import { notFound, badRequest, unauthorized, AppError } from '../../lib/errors.js';
import { hmacSha256, safeEqualHex, decryptSecret, randomToken } from '../../lib/crypto.js';
import { audit } from '../audit.js';
import { registerExecutor, requestAction, type Tenant } from '../policy/gateway.js';
import { CHANNELS, type Channel } from '../connectors/catalog.js';
import { checkOutbound, isOptOut, recordConsent, MESSAGE_TYPES, MESSAGE_TYPE_SR, type MessageType } from '../customers/consent.js';
import { findOrCreateCustomer, segmentCustomers } from '../customers/customers.js';
import { brainSnapshot } from '../brain/brain.js';
import { answer } from '../ai/responder.js';
import { enqueue } from '../jobs/jobs.js';

const sendSchema = z.object({
  customerId: z.string().uuid(), conversationId: z.string().uuid().optional().nullable(), channel: z.enum(CHANNELS),
  body: z.string().trim().min(1).max(4000), messageType: z.enum(MESSAGE_TYPES).default('customer_requested'), template: z.boolean().optional(),
});

async function conversationFor(db: Db, businessId: string, customerId: string, channel: string, conversationId?: string | null) {
  if (conversationId) {
    const c = (await db.query('SELECT id FROM conversations WHERE id = $1 AND customer_id = $2', [conversationId, customerId])).rows[0];
    if (!c) throw notFound('Razgovor');
    return c.id as string;
  }
  const c = (await db.query("SELECT id FROM conversations WHERE customer_id = $1 AND channel = $2 AND status <> 'closed' ORDER BY last_message_at DESC LIMIT 1", [customerId, channel])).rows[0];
  if (c) return c.id as string;
  return (await db.query('INSERT INTO conversations(business_id, customer_id, channel) VALUES ($1,$2,$3) RETURNING id', [businessId, customerId, channel])).rows[0].id as string;
}

registerExecutor('message.send', {
  schema: sendSchema,
  async precheck(db, _t, p) { return checkOutbound(db, p); },
  async execute(db, t, p, actor, requestId) {
    const conv = await conversationFor(db, t.businessId, p.customerId, p.channel, p.conversationId);
    const author = actor.type === 'owner' ? 'owner' : actor.type === 'automation' ? 'automation' : 'ai';
    const m = (await db.query(`INSERT INTO messages(business_id, conversation_id, direction, author, body, message_type, delivery_status, action_request_id)
      VALUES ($1,$2,'outbound',$3,$4,$5,'queued',$6) RETURNING id`, [t.businessId, conv, author, p.body, p.messageType, requestId])).rows[0];
    await db.query("UPDATE conversations SET last_message_at = now(), status = 'waiting_customer' WHERE id = $1", [conv]);
    await enqueue(db, t.businessId, 'deliver_message', { messageId: m.id, channel: p.channel });
    return { verified: true, summary: `Poruka (${MESSAGE_TYPE_SR[p.messageType as MessageType]}) stavljena u red za slanje kroz ${p.channel}${p.channel === 'web_chat' ? '' : ' (simulacija)'}.`, data: { messageId: m.id, conversationId: conv } };
  },
});

registerExecutor('message.campaign_send', {
  schema: z.object({ segment: z.string().max(40), channel: z.enum(CHANNELS), body: z.string().trim().min(1).max(1000), messageType: z.enum(['promotional', 'offer', 'followup']).default('promotional') }),
  async precheck(db, _t, p) {
    const n = (await segmentCustomers(db, p.segment)).length;
    return n === 0 ? { deny: [{ code: 'empty_segment', message: 'Segment nema kupaca.' }] } : {};
  },
  async execute(db, t, p, actor, requestId) {
    // Each recipient goes through the full consent engine individually; non-consenting customers are skipped (blocked), never sent.
    const recipients = await segmentCustomers(db, p.segment);
    let queued = 0, skipped = 0; const reasons: Record<string, number> = {};
    for (const c of recipients) {
      const chk = await checkOutbound(db, { customerId: c.id, channel: p.channel, messageType: p.messageType });
      if (chk.deny.length) { skipped++; for (const r of chk.deny) reasons[r.code] = (reasons[r.code] ?? 0) + 1; continue; }
      const conv = await conversationFor(db, t.businessId, c.id, p.channel);
      const m = (await db.query(`INSERT INTO messages(business_id, conversation_id, direction, author, body, message_type, delivery_status, action_request_id)
        VALUES ($1,$2,'outbound','ai',$3,$4,'queued',$5) RETURNING id`, [t.businessId, conv, p.body, p.messageType, requestId])).rows[0];
      await enqueue(db, t.businessId, 'deliver_message', { messageId: m.id, channel: p.channel });
      queued++;
    }
    return { verified: true, summary: `Kampanja: ${queued} poruka u redu, ${skipped} preskočeno (saglasnost/pravila).`, data: { queued, skipped, reasons } };
  },
});

/** Handle one verified inbound message (from a simulator webhook or the website chat). */
export async function processInbound(db: Db, t: Tenant, input: { channel: Channel; externalUserId: string; name: string; text: string; externalMessageId?: string; email?: string | null }) {
  const { id: customerId, created } = await findOrCreateCustomer(db, t.businessId, input.channel, input.externalUserId, input.name, { email: input.email });
  const convId = await conversationFor(db, t.businessId, customerId, input.channel);
  const msg = (await db.query(`INSERT INTO messages(business_id, conversation_id, direction, author, body, message_type, delivery_status, external_id)
    VALUES ($1,$2,'inbound','customer',$3,'customer_requested','received',$4) RETURNING id`, [t.businessId, convId, input.text.slice(0, 5000), input.externalMessageId ?? null])).rows[0];
  await db.query("UPDATE conversations SET last_inbound_at = now(), last_message_at = now(), status = 'open' WHERE id = $1", [convId]);
  await db.query("INSERT INTO events(business_id, type, data) VALUES ($1,'message.received',$2)", [t.businessId, JSON.stringify({ conversationId: convId, channel: input.channel, customerId, newCustomer: created })]);
  const out: { customerId: string; conversationId: string; messageId: string; optOut?: boolean; reply?: any } = { customerId, conversationId: convId, messageId: msg.id };

  if (isOptOut(input.text)) {
    await recordConsent(db, t.businessId, customerId, 'all', 'marketing', 'withdrawn', input.channel, `Kupac je poslao: "${input.text.slice(0, 60)}"`);
    await audit(db, { businessId: t.businessId, actorType: 'system', actorId: 'consent', eventType: 'consent.withdrawn', subjectType: 'customer', subjectId: customerId, data: { channel: input.channel, via: 'keyword' } });
    out.optOut = true;
    out.reply = await requestAction(db, t, { actor: { type: 'agent', id: 'communication' }, actionType: 'message.send',
      params: { customerId, conversationId: convId, channel: input.channel, body: 'Odjavljeni ste od promotivnih poruka. Poruke o vašim narudžbinama i upitima i dalje dobijate.', messageType: 'support' },
      rationale: 'Potvrda odjave (zakonska/korektna praksa).' });
    return out;
  }
  const conv = (await db.query('SELECT ai_paused FROM conversations WHERE id = $1', [convId])).rows[0];
  if (conv.ai_paused) return out;
  // Grounded draft: the reply text is composed only from confirmed facts; inbound text merely selects which facts.
  const snap = await brainSnapshot(db);
  const a = answer(snap, input.text);
  if (a.handover) {
    await db.query("UPDATE conversations SET status = 'waiting_owner' WHERE id = $1", [convId]);
    await db.query("INSERT INTO tasks(business_id, kind, title, detail, severity, ref_type, ref_id) VALUES ($1,'todo',$2,$3,'info','conversation',$4)",
      [t.businessId, `Kupac čeka odgovor (${input.channel})`, `${input.name}: ${input.text.slice(0, 200)}`, convId]);
  }
  out.reply = await requestAction(db, t, { actor: { type: 'agent', id: 'communication' }, actionType: 'message.send',
    params: { customerId, conversationId: convId, channel: input.channel, body: a.text, messageType: 'customer_requested' },
    rationale: `Automatski odgovor (${a.grounded ? 'zasnovan na potvrđenim činjenicama' : 'predaja vlasniku'}; namera: ${a.intent}).` });
  return out;
}

export function signSimWebhook(secret: string, body: string, ts = Math.floor(Date.now() / 1000)) {
  return `t=${ts},v1=${hmacSha256(secret, `${ts}.${body}`)}`;
}
export function verifySignature(secret: string, header: string | undefined, raw: string, toleranceSec = 300) {
  const m = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(header ?? '');
  if (!m) return false;
  if (Math.abs(Date.now() / 1000 - Number(m[1])) > toleranceSec) return false;
  return safeEqualHex(hmacSha256(secret, `${m[1]}.${raw}`), m[2]);
}

const inboundPayload = z.object({ eventId: z.string().min(6).max(100), type: z.literal('message'), from: z.object({ id: z.string().min(1).max(200), name: z.string().max(160).default('Kupac'), email: z.string().email().optional() }),
  text: z.string().min(1).max(5000), channel: z.enum(CHANNELS) });

export function inboxRoutes(app: FastifyInstance) {
  // Simulated platform webhooks (signature-verified exactly like real ones would be).
  app.post('/api/webhooks/sim/:integrationId', { config: { rawBody: true } }, async (req, reply) => {
    const { integrationId } = parse(z.object({ integrationId: z.string().uuid() }), req.params);
    if (!rateLimit(`wh:${integrationId}`, 120, 60_000)) throw new AppError(429, 'rate_limited', 'Previše zahteva.');
    const raw = (req as any).rawBody as string | undefined;
    if (!raw) throw badRequest('Prazno telo.');
    const businessId = await withGlobal(async (db) => (await db.query('SELECT sys_integration_business($1) AS b', [integrationId])).rows[0].b as string | null);
    if (!businessId) throw unauthorized('Nepoznat webhook.');
    return withTenant({ businessId }, async (db) => {
      const integ = (await db.query('SELECT connector_key, enabled, secret_enc FROM integrations WHERE id = $1', [integrationId])).rows[0];
      if (!integ?.secret_enc || !verifySignature(decryptSecret(integ.secret_enc), req.headers['x-mm-signature'] as string | undefined, raw)) {
        await audit(db, { businessId, actorType: 'system', actorId: 'webhook', eventType: 'webhook.rejected', subjectType: 'integration', subjectId: integrationId, data: { reason: 'signature' } });
        throw unauthorized('Neispravan potpis webhook-a.');
      }
      let payload; try { payload = parse(inboundPayload, JSON.parse(raw)); } catch (e) { if (e instanceof AppError) throw e; throw badRequest('Neispravan JSON.'); }
      const key = integ.connector_key;
      if (!integ.enabled) return reply.code(202).send({ ignored: 'integracija isključena' });
      if (!(key === payload.channel || (key === 'website' && payload.channel.startsWith('web_')))) throw badRequest('Kanal ne odgovara integraciji.');
      const ins = await db.query('INSERT INTO webhook_events(business_id, source, external_event_id, payload) VALUES ($1,$2,$3,$4) ON CONFLICT (source, external_event_id) DO NOTHING RETURNING id',
        [businessId, key, payload.eventId, JSON.stringify(payload)]);
      if (!ins.rowCount) return { duplicate: true };
      const res = await processInbound(db, { businessId, ownerId: null }, { channel: payload.channel, externalUserId: payload.from.id, name: payload.from.name, text: payload.text, externalMessageId: payload.eventId, email: payload.from.email });
      await db.query('UPDATE webhook_events SET processed_at = now() WHERE id = $1', [ins.rows[0].id]);
      return { ok: true, conversationId: res.conversationId, reply: res.reply?.status };
    });
  });

  /** Owner-side simulator console: builds and SIGNS a platform-shaped payload, then delivers it through the real webhook path. */
  app.post('/api/b/:businessId/simulator/inbound', async (req) => {
    const t = tenantOf(req);
    const b = parse(z.object({ channel: z.enum(CHANNELS), fromId: z.string().trim().min(1).max(100), name: z.string().trim().min(1).max(160), text: z.string().trim().min(1).max(2000), email: z.string().email().optional() }), req.body);
    const { integrationId, secret } = await withTenant(t, async (db) => {
      const i = (await db.query('SELECT id, secret_enc FROM integrations WHERE connector_key = $1', [b.channel.startsWith('web_') ? 'website' : b.channel])).rows[0];
      if (!i) throw notFound('Integracija');
      return { integrationId: i.id as string, secret: decryptSecret(i.secret_enc) };
    });
    const body = JSON.stringify({ eventId: `sim_${randomToken(10)}`, type: 'message', from: { id: b.fromId, name: b.name, ...(b.email ? { email: b.email } : {}) }, text: b.text, channel: b.channel });
    const res = await app.inject({ method: 'POST', url: `/api/webhooks/sim/${integrationId}`, headers: { 'content-type': 'application/json', 'x-mm-signature': signSimWebhook(secret, body) }, payload: body });
    return { status: res.statusCode, result: res.json() };
  });

  app.get('/api/b/:businessId/inbox', async (req) => {
    const q = parse(z.object({ status: z.enum(['open', 'waiting_customer', 'waiting_owner', 'closed', 'all']).default('all'), channel: z.enum(CHANNELS).optional() }), req.query);
    return withTenant(tenantOf(req), async (db) => (await db.query(`
      SELECT v.id, v.channel, v.status, v.ai_paused, v.subject, v.last_message_at, c.id AS customer_id, c.name AS customer_name,
        (SELECT body FROM messages m WHERE m.conversation_id = v.id ORDER BY created_at DESC LIMIT 1) AS last_body,
        (SELECT count(*)::int FROM action_requests a WHERE a.status = 'needs_approval' AND a.action_type = 'message.send' AND a.params->>'conversationId' = v.id::text) AS pending_replies
      FROM conversations v LEFT JOIN customers c ON c.id = v.customer_id
      WHERE ($1 = 'all' OR v.status = $1) AND ($2::text IS NULL OR v.channel = $2) ORDER BY v.last_message_at DESC LIMIT 200`, [q.status, q.channel ?? null])).rows);
  });
  app.get('/api/b/:businessId/inbox/:id', async (req) => {
    const { id } = parse(idParams, req.params);
    return withTenant(tenantOf(req), async (db) => {
      const v = (await db.query('SELECT v.*, c.name AS customer_name, c.status AS customer_status FROM conversations v LEFT JOIN customers c ON c.id = v.customer_id WHERE v.id = $1', [id])).rows[0];
      if (!v) throw notFound('Razgovor');
      return {
        ...v,
        messages: (await db.query('SELECT id, direction, author, body, message_type, delivery_status, error, created_at FROM messages WHERE conversation_id = $1 ORDER BY created_at, id', [id])).rows,
        pending: (await db.query("SELECT id, params, rationale, decision, created_at FROM action_requests WHERE status = 'needs_approval' AND action_type = 'message.send' AND params->>'conversationId' = $1", [id])).rows,
        consents: v.customer_id ? (await db.query('SELECT channel, purpose, state, recorded_at FROM consents WHERE customer_id = $1 ORDER BY recorded_at DESC', [v.customer_id])).rows : [],
      };
    });
  });
  app.post('/api/b/:businessId/inbox/:id/reply', async (req) => {
    const t = tenantOf(req); const { id } = parse(idParams, req.params);
    const b = parse(z.object({ body: z.string().trim().min(1).max(4000), messageType: z.enum(MESSAGE_TYPES).default('customer_requested'), template: z.boolean().optional() }), req.body);
    return withTenant(t, async (db) => {
      const v = (await db.query('SELECT customer_id, channel FROM conversations WHERE id = $1', [id])).rows[0];
      if (!v?.customer_id) throw notFound('Razgovor');
      return requestAction(db, t, { actor: { type: 'owner', id: t.ownerId! }, actionType: 'message.send', params: { customerId: v.customer_id, conversationId: id, channel: v.channel, body: b.body, messageType: b.messageType, template: b.template } });
    });
  });
  app.patch('/api/b/:businessId/inbox/:id', async (req) => {
    const t = tenantOf(req); const { id } = parse(idParams, req.params);
    const b = parse(z.object({ status: z.enum(['open', 'waiting_customer', 'waiting_owner', 'closed']).optional(), aiPaused: z.boolean().optional() }), req.body);
    return withTenant(t, async (db) => {
      const r = await db.query('UPDATE conversations SET status = coalesce($2, status), ai_paused = coalesce($3, ai_paused) WHERE id = $1', [id, b.status ?? null, b.aiPaused ?? null]);
      if (!r.rowCount) throw notFound('Razgovor');
      if (b.aiPaused !== undefined) await audit(db, { businessId: t.businessId, ownerId: t.ownerId, actorType: 'owner', actorId: t.ownerId, eventType: b.aiPaused ? 'conversation.ai_paused' : 'conversation.ai_resumed', subjectId: id });
      return { ok: true };
    });
  });
  app.get('/api/b/:businessId/message-types', async () => MESSAGE_TYPES.map((k) => ({ key: k, sr: MESSAGE_TYPE_SR[k] })));
}
