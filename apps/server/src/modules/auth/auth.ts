import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { withGlobal, withOwner } from '../../db/tenant.js';
import { hashPassword, verifyPassword, randomToken, sha256, DUMMY_HASH } from '../../lib/crypto.js';
import { AppError, unauthorized } from '../../lib/errors.js';
import { parse, rateLimit, requireAuth } from '../../lib/http.js';
import { config } from '../../config.js';
import { audit } from '../audit.js';

export const COOKIE = 'mm_session';
const email = z.string().trim().toLowerCase().email().max(254);
const password = z.string().min(10, 'Lozinka mora imati najmanje 10 karaktera.').max(200);

async function createSession(ownerId: string, req: FastifyRequest, reply: FastifyReply) {
  const token = randomToken(32);
  await withGlobal((db) => db.query(
    `INSERT INTO sessions(owner_id, token_hash, expires_at, ip, user_agent) VALUES ($1,$2, now() + make_interval(hours => $3), $4, $5)`,
    [ownerId, sha256(token), config.session.ttlHours, req.ip, String(req.headers['user-agent'] ?? '').slice(0, 200)]));
  reply.setCookie(COOKIE, token, { path: '/', httpOnly: true, sameSite: 'strict', secure: config.apiOrigin.startsWith('https://'), // Secure whenever the browser reaches the app over HTTPS (e.g. online preview)
    maxAge: config.session.ttlHours * 3600 });
}

/** Resolve session cookie → req.auth (idle timeout + absolute expiry). */
export async function authenticate(req: FastifyRequest) {
  const token = req.cookies?.[COOKIE];
  if (!token || token.length > 100) return;
  const row = await withGlobal(async (db) => {
    const r = await db.query(
      `SELECT s.id, s.owner_id, s.last_auth_at, s.last_seen_at, s.expires_at, o.email, o.display_name FROM sessions s JOIN owners o ON o.id = s.owner_id
       WHERE s.token_hash = $1`, [sha256(token)]);
    const s = r.rows[0];
    if (!s) return null;
    const idleExpired = Date.now() - new Date(s.last_seen_at).getTime() > config.session.idleHours * 3600_000;
    if (new Date(s.expires_at) < new Date() || idleExpired) { await db.query('DELETE FROM sessions WHERE id = $1', [s.id]); return null; }
    await db.query('UPDATE sessions SET last_seen_at = now() WHERE id = $1', [s.id]);
    return s;
  });
  if (row) req.auth = { ownerId: row.owner_id, sessionId: row.id, email: row.email, displayName: row.display_name, lastAuthAt: new Date(row.last_auth_at) };
}

export function authRoutes(app: FastifyInstance) {
  app.post('/api/auth/register', async (req, reply) => {
    if (!rateLimit(`register:${req.ip}`, 10, 3600_000)) throw new AppError(429, 'rate_limited', 'Previše pokušaja. Pokušajte kasnije.');
    const body = parse(z.object({ email, password, displayName: z.string().trim().min(1).max(120) }), req.body);
    const hash = await hashPassword(body.password);
    const owner = await withGlobal(async (db) => {
      const r = await db.query('INSERT INTO owners(email, password_hash, display_name) VALUES ($1,$2,$3) ON CONFLICT (email) DO NOTHING RETURNING id', [body.email, hash, body.displayName]);
      return r.rows[0];
    });
    // Generic response if the email exists (no account enumeration through different messages).
    if (!owner) throw new AppError(400, 'registration_failed', 'Registracija nije uspela. Ako već imate nalog, prijavite se.');
    await withOwner(owner.id, (db) => audit(db, { businessId: null, ownerId: owner.id, actorType: 'owner', actorId: owner.id, eventType: 'auth.registered' }));
    await createSession(owner.id, req, reply);
    return { ok: true };
  });

  app.post('/api/auth/login', async (req, reply) => {
    const body = parse(z.object({ email, password: z.string().max(200) }), req.body);
    if (!rateLimit(`login:${req.ip}`, 20, 15 * 60_000) || !rateLimit(`login-email:${body.email}`, 10, 15 * 60_000))
      throw new AppError(429, 'rate_limited', 'Previše pokušaja prijave. Pokušajte za 15 minuta.');
    const owner = await withGlobal(async (db) => (await db.query('SELECT id, password_hash, locked_until FROM owners WHERE email = $1', [body.email])).rows[0]);
    const ok = await verifyPassword(body.password, owner?.password_hash ?? DUMMY_HASH);
    if (!owner || !ok || (owner.locked_until && new Date(owner.locked_until) > new Date())) {
      if (owner) await withGlobal((db) => db.query(
        `UPDATE owners SET failed_logins = failed_logins + 1, locked_until = CASE WHEN failed_logins + 1 >= 10 THEN now() + interval '15 minutes' ELSE locked_until END WHERE id = $1`, [owner.id]));
      throw unauthorized('Pogrešan email ili lozinka.');
    }
    await withGlobal((db) => db.query('UPDATE owners SET failed_logins = 0, locked_until = NULL WHERE id = $1', [owner.id]));
    await withOwner(owner.id, (db) => audit(db, { businessId: null, ownerId: owner.id, actorType: 'owner', actorId: owner.id, eventType: 'auth.login', data: { ip: req.ip } }));
    await createSession(owner.id, req, reply);
    return { ok: true };
  });

  app.post('/api/auth/logout', async (req, reply) => {
    if (req.auth) await withGlobal((db) => db.query('DELETE FROM sessions WHERE id = $1', [req.auth!.sessionId]));
    reply.clearCookie(COOKIE, { path: '/' });
    return { ok: true };
  });

  app.get('/api/auth/me', async (req) => {
    const a = requireAuth(req);
    const theme = await withGlobal(async (db) => (await db.query('SELECT theme, locale FROM owners WHERE id = $1', [a.ownerId])).rows[0]);
    return { id: a.ownerId, email: a.email, displayName: a.displayName, theme: theme.theme, locale: theme.locale,
      recentAuth: Date.now() - a.lastAuthAt.getTime() < config.session.reauthMinutes * 60_000 };
  });

  app.post('/api/auth/reauth', async (req) => {
    const a = requireAuth(req);
    if (!rateLimit(`reauth:${a.ownerId}`, 10, 15 * 60_000)) throw new AppError(429, 'rate_limited', 'Previše pokušaja.');
    const { password: pw } = parse(z.object({ password: z.string().max(200) }), req.body);
    const o = await withGlobal(async (db) => (await db.query('SELECT password_hash FROM owners WHERE id = $1', [a.ownerId])).rows[0]);
    if (!(await verifyPassword(pw, o.password_hash))) throw unauthorized('Pogrešna lozinka.');
    await withGlobal((db) => db.query('UPDATE sessions SET last_auth_at = now() WHERE id = $1', [a.sessionId]));
    return { ok: true };
  });

  app.patch('/api/auth/preferences', async (req) => {
    const a = requireAuth(req);
    const b = parse(z.object({ theme: z.enum(['light', 'dark', 'system']).optional(), locale: z.enum(['sr-Latn', 'sr-Cyrl', 'en']).optional() }), req.body);
    await withGlobal((db) => db.query('UPDATE owners SET theme = coalesce($2, theme), locale = coalesce($3, locale) WHERE id = $1', [a.ownerId, b.theme ?? null, b.locale ?? null]));
    return { ok: true };
  });

  app.get('/api/auth/sessions', async (req) => {
    const a = requireAuth(req);
    const rows = await withGlobal(async (db) => (await db.query('SELECT id, created_at, last_seen_at, ip, user_agent FROM sessions WHERE owner_id = $1 ORDER BY last_seen_at DESC', [a.ownerId])).rows);
    return rows.map((r) => ({ ...r, current: r.id === a.sessionId }));
  });
  app.post('/api/auth/sessions/revoke-others', async (req) => {
    const a = requireAuth(req);
    await withGlobal((db) => db.query('DELETE FROM sessions WHERE owner_id = $1 AND id <> $2', [a.ownerId, a.sessionId]));
    return { ok: true };
  });
}
