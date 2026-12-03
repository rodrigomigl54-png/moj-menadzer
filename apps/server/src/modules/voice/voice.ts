import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { withTenant, withGlobal } from '../../db/tenant.js';
import { parse, tenantOf, rateLimit } from '../../lib/http.js';
import { AppError, unauthorized, notFound } from '../../lib/errors.js';
import { safeEqualHex } from '../../lib/crypto.js';
import { config } from '../../config.js';
import { brainSnapshot } from '../brain/brain.js';
import { answer } from '../ai/responder.js';
import { managerReply } from '../ai/manager.js';

const voiceBase = () => `http://127.0.0.1:${config.voicePort}`;

/** Behind an HTTP(S)-only port-forwarding proxy (online preview) the browser cannot reach the voice service's WebRTC media (UDP). */
export const PREVIEW_VOICE_NOTE = 'Online pregled (GitHub Codespaces) prosleđuje samo HTTP(S) saobraćaj, a WebRTC zvuk koristi UDP. Zato se glasovna veza ovde verovatno neće uspostaviti. Interfejs je vidljiv; zvuk, VAD, prekidanje i tišina su testirani automatski (CI).';
export async function voiceStatus() {
  const r0 = await voiceStatusRaw();
  return config.preview === 'codespaces' ? { ...r0, previewNote: PREVIEW_VOICE_NOTE } : r0;
}
async function voiceStatusRaw() {
  try {
    const r = await fetch(`${voiceBase()}/health`, { signal: AbortSignal.timeout(1500), headers: { 'x-mm-voice-token': config.voiceToken } });
    if (!r.ok) return { running: false, reason: `HTTP ${r.status}` };
    return { running: true, ...(await r.json()) };
  } catch (e) { return { running: false, reason: 'Glasovni servis nije pokrenut (pnpm voice).' }; }
}

/** Creates a voice session row and forwards the browser's SDP offer to the local voice service (aiortc). */
export async function createVoiceSession(p: { businessId: string; surface: 'app' | 'website'; sdp: string }) {
  const id = await withTenant({ businessId: p.businessId }, async (db) => {
    const b = (await db.query('SELECT emergency_stop FROM businesses WHERE id = $1', [p.businessId])).rows[0];
    if (b.emergency_stop) throw new AppError(503, 'paused', 'Glasovni asistent je pauziran (hitno zaustavljanje).');
    const a = (await db.query("SELECT enabled FROM agent_settings WHERE agent_key = 'voice'")).rows[0];
    if (!a?.enabled) throw new AppError(503, 'agent_disabled', 'Glasovni agent je isključen.');
    return (await db.query('INSERT INTO voice_sessions(business_id, surface) VALUES ($1,$2) RETURNING id', [p.businessId, p.surface])).rows[0].id as string;
  });
  let r: Response;
  try {
    r = await fetch(`${voiceBase()}/offer`, { method: 'POST', signal: AbortSignal.timeout(8000), headers: { 'content-type': 'application/json', 'x-mm-voice-token': config.voiceToken },
      body: JSON.stringify({ sdp: p.sdp, type: 'offer', sessionId: id, surface: p.surface }) });
  } catch {
    await withTenant({ businessId: p.businessId }, (db) => db.query("UPDATE voice_sessions SET status = 'failed', ended_at = now() WHERE id = $1", [id]));
    throw new AppError(503, 'voice_unavailable', 'Glasovni servis nije pokrenut. Pokrenite ga komandom: pnpm voice');
  }
  if (!r.ok) throw new AppError(502, 'voice_error', 'Glasovni servis je odbio vezu.');
  return { ...(await r.json()), sessionId: id };
}

function checkToken(h: unknown) {
  const t = String(h ?? '');
  if (t.length !== config.voiceToken.length || !safeEqualHex(Buffer.from(t).toString('hex'), Buffer.from(config.voiceToken).toString('hex'))) throw unauthorized('Neispravan token glasovnog servisa.');
}

export function voiceRoutes(app: FastifyInstance) {
  app.get('/api/voice/status', async () => voiceStatus());
  app.post('/api/b/:businessId/voice/offer', async (req) => {
    const t = tenantOf(req);
    if (!rateLimit(`voice:${t.ownerId}`, 10, 60_000)) throw new AppError(429, 'rate_limited', 'Previše pokušaja.');
    const b = parse(z.object({ sdp: z.string().max(20000), type: z.literal('offer') }), req.body);
    await withTenant(t, async () => {}); // ownership check
    return createVoiceSession({ businessId: t.businessId, surface: 'app', sdp: b.sdp });
  });
  app.get('/api/b/:businessId/voice/sessions', async (req) => withTenant(tenantOf(req), async (db) => (await db.query('SELECT id, surface, status, turns, created_at, ended_at FROM voice_sessions ORDER BY created_at DESC LIMIT 50')).rows));

  /** Called only by the local voice service (shared secret, loopback). Returns the grounded reply text for one user turn. */
  app.post('/api/internal/voice/turn', async (req) => {
    checkToken(req.headers['x-mm-voice-token']);
    const b = parse(z.object({ sessionId: z.string().uuid(), text: z.string().trim().min(1).max(1000), source: z.enum(['stt', 'typed', 'simulated_stt']) }), req.body);
    const owner = await withGlobal(async (db) => (await db.query('SELECT * FROM sys_voice_session($1)', [b.sessionId])).rows[0]);
    if (!owner) throw notFound('Glasovna sesija');
    return withTenant({ businessId: owner.business_id }, async (db) => {
      const s = (await db.query("SELECT status FROM voice_sessions WHERE id = $1", [b.sessionId])).rows[0];
      if (s.status !== 'active') throw new AppError(409, 'ended', 'Sesija je završena.');
      const reply = owner.surface === 'app' ? (await managerReply(db, { businessId: owner.business_id, ownerId: null }, b.text, { voice: true })).text : answer(await brainSnapshot(db), b.text).text;
      await db.query("UPDATE voice_sessions SET turns = turns || $2::jsonb WHERE id = $1", [b.sessionId, JSON.stringify([{ at: new Date().toISOString(), source: b.source, user: b.text.slice(0, 500), assistant: reply.slice(0, 1000) }])]);
      return { reply };
    });
  });
  app.post('/api/internal/voice/end', async (req) => {
    checkToken(req.headers['x-mm-voice-token']);
    const b = parse(z.object({ sessionId: z.string().uuid(), status: z.enum(['ended', 'failed']).default('ended') }), req.body);
    const owner = await withGlobal(async (db) => (await db.query('SELECT * FROM sys_voice_session($1)', [b.sessionId])).rows[0]);
    if (!owner) throw notFound('Glasovna sesija');
    await withTenant({ businessId: owner.business_id }, (db) => db.query('UPDATE voice_sessions SET status = $2, ended_at = now() WHERE id = $1', [b.sessionId, b.status]));
    return { ok: true };
  });
}
