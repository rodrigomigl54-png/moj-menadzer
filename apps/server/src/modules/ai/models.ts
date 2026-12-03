import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Db } from '../../db/pool.js';
import { withTenant } from '../../db/tenant.js';
import { parse, tenantOf } from '../../lib/http.js';
import { badRequest } from '../../lib/errors.js';
import { config } from '../../config.js';
import { audit } from '../audit.js';
import { DETERMINISTIC_LABEL } from './responder.js';

export const TASK_TYPES = { owner_chat: 'Razgovor sa vlasnikom', customer_reply: 'Odgovori kupcima', site_copy: 'Tekstovi za sajt', analysis: 'Analiza', extraction: 'Izvlačenje podataka iz dokumenata', stt: 'Prepoznavanje govora (STT)', tts: 'Sinteza govora (TTS)' } as const;
export interface ModelEntry { provider: string; model: string; label: string; tasks: string[]; local: boolean; cost: string; licence: string; available: boolean; reason?: string }

/** Ollama is accepted only on loopback — no remote endpoints, no data leaves the machine. */
function ollamaUrl() {
  try { const u = new URL(config.ollamaUrl); return ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname) ? u.origin : null; } catch { return null; }
}
let cache: { at: number; models: ModelEntry[] } | null = null;
export async function registry(force = false): Promise<ModelEntry[]> {
  if (!force && cache && Date.now() - cache.at < 30_000) return cache.models;
  const models: ModelEntry[] = [
    { provider: 'deterministic', model: 'rules-sr-v1', label: DETERMINISTIC_LABEL, tasks: ['owner_chat', 'customer_reply', 'site_copy', 'analysis', 'extraction'], local: true, cost: 'besplatno', licence: 'kod projekta', available: true },
    { provider: 'espeak-ng', model: 'sr', label: 'eSpeak NG — srpski glas (robotski kvalitet)', tasks: ['tts'], local: true, cost: 'besplatno', licence: 'GPL-3.0 (zaseban proces)', available: false, reason: 'proverava glasovni servis' },
    { provider: 'none', model: 'stt', label: 'Lokalni STT model', tasks: ['stt'], local: true, cost: '—', licence: '—', available: false, reason: 'Nijedan STT model nije instaliran (preuzimanje modela je blokirano u ovom okruženju; Hugging Face se ne koristi).' },
  ];
  const ou = ollamaUrl();
  if (ou) {
    try {
      const r = await fetch(`${ou}/api/tags`, { signal: AbortSignal.timeout(1200) });
      const j = await r.json() as { models?: { name: string }[] };
      for (const m of j.models ?? []) models.push({ provider: 'ollama', model: m.name, label: `Ollama: ${m.name} (lokalno)`, tasks: ['owner_chat', 'site_copy', 'analysis'], local: true, cost: 'besplatno (lokalno)', licence: 'zavisi od modela — proveriti', available: true });
      if (!j.models?.length) models.push({ provider: 'ollama', model: '-', label: 'Ollama', tasks: [], local: true, cost: 'besplatno', licence: '-', available: false, reason: 'Ollama radi, ali nema instaliranih modela.' });
    } catch { models.push({ provider: 'ollama', model: '-', label: 'Ollama (lokalni LLM)', tasks: ['owner_chat', 'site_copy', 'analysis'], local: true, cost: 'besplatno', licence: '-', available: false, reason: `Nije dostupno na ${ou}.` }); }
  }
  try {
    const r = await fetch(`http://127.0.0.1:${config.voicePort}/health`, { signal: AbortSignal.timeout(800), headers: { 'x-mm-voice-token': config.voiceToken } });
    const h = await r.json() as any;
    models[1].available = !!h.tts?.available; models[1].reason = h.tts?.available ? undefined : (h.tts?.reason ?? 'TTS nije dostupan');
    if (h.stt?.available) { models[2].available = true; models[2].label = h.stt.label; models[2].reason = undefined; }
  } catch { models[1].reason = 'Glasovni servis nije pokrenut.'; }
  cache = { at: Date.now(), models };
  return models;
}

/** Routing: owner override > manual setting > best available (recommend). Unavailable models are never used silently. */
export async function routeModel(db: Db, task: string) {
  const reg = await registry();
  const s = (await db.query('SELECT provider, model FROM model_settings WHERE task_type = $1', [task])).rows[0];
  const ok = (m?: ModelEntry) => m && m.available && m.tasks.includes(task);
  if (s) {
    const m = reg.find((x) => x.provider === s.provider && x.model === s.model);
    if (ok(m)) return { ...m!, routedBy: 'manual' as const };
    const fallback = reg.find((x) => ok(x));
    return { ...(fallback ?? reg[0]), routedBy: 'fallback' as const, warning: `Izabrani model (${s.provider}/${s.model}) trenutno nije aktivan — koristi se ${fallback?.label ?? 'deterministički režim'}.` };
  }
  const best = reg.find((x) => ok(x) && x.provider === 'ollama') ?? reg.find((x) => ok(x));
  return { ...(best ?? reg[0]), routedBy: 'automatic' as const };
}

export function modelRoutes(app: FastifyInstance) {
  app.get('/api/b/:businessId/models', async (req) => withTenant(tenantOf(req), async (db) => {
    const reg = await registry(true);
    const settings = (await db.query('SELECT task_type, provider, model FROM model_settings')).rows;
    const routes: Record<string, unknown> = {};
    for (const k of Object.keys(TASK_TYPES)) routes[k] = await routeModel(db, k);
    return { tasks: TASK_TYPES, models: reg, settings, routes,
      notice: 'Nijedan plaćeni ni udaljeni AI servis nije povezan. Jezički model trenutno NIJE aktivan; asistent radi u lokalnom determinističkom režimu.' };
  }));
  app.put('/api/b/:businessId/models/:task', async (req) => {
    const t = tenantOf(req);
    const { task } = parse(z.object({ businessId: z.string(), task: z.enum(Object.keys(TASK_TYPES) as [string, ...string[]]) }), req.params);
    const b = parse(z.object({ provider: z.string().max(40), model: z.string().max(100) }).nullable(), req.body);
    return withTenant(t, async (db) => {
      if (b === null) await db.query('DELETE FROM model_settings WHERE task_type = $1', [task]);
      else {
        const reg = await registry();
        if (!reg.some((m) => m.provider === b.provider && m.model === b.model)) throw badRequest('Model nije u registru (dozvoljeni su samo lokalni, besplatni modeli).');
        await db.query('INSERT INTO model_settings(business_id, task_type, provider, model) VALUES ($1,$2,$3,$4) ON CONFLICT (business_id, task_type) DO UPDATE SET provider = EXCLUDED.provider, model = EXCLUDED.model', [t.businessId, task, b.provider, b.model]);
      }
      await audit(db, { businessId: t.businessId, ownerId: t.ownerId, actorType: 'owner', actorId: t.ownerId, eventType: 'model.setting', subjectId: task, data: b ?? { reset: true } });
      return routeModel(db, task);
    });
  });
}
