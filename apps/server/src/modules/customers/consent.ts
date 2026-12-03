import type { Db } from '../../db/pool.js';
import type { Reason } from '../policy/engine.js';
import { normalize } from '../../lib/text.js';

export const MESSAGE_TYPES = ['customer_requested', 'transactional', 'support', 'followup', 'promotional', 'offer'] as const;
export type MessageType = (typeof MESSAGE_TYPES)[number];
export const MESSAGE_TYPE_SR: Record<MessageType, string> = {
  customer_requested: 'Odgovor na upit kupca', transactional: 'Transakciona (narudžbina, termin)', support: 'Podrška',
  followup: 'Follow-up', promotional: 'Promotivna', offer: 'Ponuda',
};
const MARKETING: MessageType[] = ['promotional', 'offer'];
export const OPT_OUT_WORDS = ['stop', 'odjava', 'odjavi', 'odjavite me', 'unsubscribe', 'ne zelim poruke', 'ne šaljite', 'ne saljite'];
/** Max non-transactional outbound messages per customer per 7 days (Q-21 proposal, configurable later). */
export const WEEKLY_NON_TRANSACTIONAL_CAP = 2;

export function purposeOf(t: MessageType): 'transactional' | 'support' | 'marketing' {
  return MARKETING.includes(t) ? 'marketing' : t === 'transactional' ? 'transactional' : 'support';
}

export async function consentState(db: Db, customerId: string, channel: string, purpose: string): Promise<'granted' | 'withdrawn' | 'none'> {
  const r = (await db.query(`SELECT state FROM consents WHERE customer_id = $1 AND purpose = $2 AND channel IN ($3, 'all') ORDER BY recorded_at DESC, id DESC LIMIT 1`,
    [customerId, purpose, channel])).rows[0];
  return r?.state ?? 'none';
}

export async function recordConsent(db: Db, businessId: string, customerId: string, channel: string, purpose: string, state: 'granted' | 'withdrawn', source: string, evidence?: string) {
  await db.query('INSERT INTO consents(business_id, customer_id, channel, purpose, state, source, evidence) VALUES ($1,$2,$3,$4,$5,$6,$7)',
    [businessId, customerId, channel, purpose, state, source, evidence?.slice(0, 500) ?? null]);
}

export function isOptOut(text: string) {
  // normalize(): Cyrillic → Latin, lowercase, no diacritics — "Одјава", "ODJAVA" and "odjava!" all match.
  const n = normalize(text).replace(/[.!?,;\s]+$/, '');
  return OPT_OUT_WORDS.map(normalize).some((w) => n === w || n.startsWith(w + ' '));
}

/**
 * Consent & channel-rule engine (doc 15). Deterministic; returns deny / approval reasons for the policy engine.
 */
export async function checkOutbound(db: Db, p: { customerId: string; channel: string; messageType: MessageType; conversationId?: string | null; template?: boolean }) {
  const deny: Reason[] = []; const requireApproval: Reason[] = [];
  const c = (await db.query('SELECT status FROM customers WHERE id = $1', [p.customerId])).rows[0];
  if (!c) return { deny: [{ code: 'customer_missing', message: 'Kupac ne postoji.' }], requireApproval };
  if (c.status === 'blocked') deny.push({ code: 'customer_blocked', message: 'Kupac je blokiran.' });
  const purpose = purposeOf(p.messageType);
  const state = await consentState(db, p.customerId, p.channel, purpose);
  const lastInbound = (await db.query(`SELECT max(m.created_at) AS t FROM messages m JOIN conversations c ON c.id = m.conversation_id
      WHERE c.customer_id = $1 AND c.channel = $2 AND m.direction = 'inbound'`, [p.customerId, p.channel])).rows[0].t as Date | null;
  const hoursSince = lastInbound ? (Date.now() - new Date(lastInbound).getTime()) / 3_600_000 : Infinity;

  if (purpose === 'marketing') {
    if (state !== 'granted') deny.push({ code: 'no_marketing_consent', message: state === 'withdrawn' ? 'Kupac se odjavio od promotivnih poruka.' : 'Nema izričite saglasnosti kupca za promotivne poruke.' });
  } else if (state === 'withdrawn') {
    deny.push({ code: 'consent_withdrawn', message: `Kupac je povukao saglasnost za ${purpose === 'transactional' ? 'transakcione' : 'poruke podrške'}.` });
  } else if (p.messageType === 'customer_requested' && hoursSince > 24 * 7 && state !== 'granted') {
    deny.push({ code: 'no_recent_request', message: 'Kupac se nije javio u poslednjih 7 dana — ovo nije odgovor na upit.' });
  } else if (p.messageType === 'followup' && hoursSince > 24 * 14 && state !== 'granted') {
    requireApproval.push({ code: 'followup_stale', message: 'Follow-up bez skorijeg kontakta — potrebna je vaša provera.' });
  }
  // Platform rule: WhatsApp free-form only inside the 24-hour customer-service window.
  if (p.channel === 'whatsapp' && hoursSince > 24 && !p.template)
    deny.push({ code: 'wa_window_closed', message: 'WhatsApp: 24h prozor je zatvoren — dozvoljena je samo odobrena šablonska poruka.' });
  if (p.channel === 'whatsapp' && (p.template || hoursSince > 24))
    requireApproval.push({ code: 'paid_channel', message: 'WhatsApp šablonske poruke se u stvarnosti naplaćuju — potrebno odobrenje (ovde simulacija, 0 RSD).' });
  if (p.channel === 'tiktok') deny.push({ code: 'channel_capability', message: 'TikTok poruke nisu dostupne (region nije potvrđen).' });
  if (p.channel === 'web_form') deny.push({ code: 'channel_capability', message: 'Web forma nema povratni kanal — odgovorite emailom ili telefonom.' });
  // Frequency cap for non-transactional
  if (purpose !== 'transactional' && p.messageType !== 'customer_requested') {
    const n = Number((await db.query(`SELECT count(*) FROM messages m JOIN conversations c ON c.id = m.conversation_id
      WHERE c.customer_id = $1 AND m.direction = 'outbound' AND m.message_type NOT IN ('transactional','customer_requested') AND m.delivery_status NOT IN ('blocked','failed')
        AND m.created_at > now() - interval '7 days'`, [p.customerId])).rows[0].count);
    if (n >= WEEKLY_NON_TRANSACTIONAL_CAP) deny.push({ code: 'frequency_cap', message: `Ograničenje učestalosti: najviše ${WEEKLY_NON_TRANSACTIONAL_CAP} netransakcione poruke nedeljno po kupcu.` });
  }
  return { deny, requireApproval };
}
