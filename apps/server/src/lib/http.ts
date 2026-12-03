import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { badRequest, unauthorized } from './errors.js';
import type { Tenant } from '../modules/policy/gateway.js';

export function parse<T>(schema: z.ZodType<T>, data: unknown): T {
  const r = schema.safeParse(data);
  if (!r.success) throw badRequest('Neispravan unos.', r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
  return r.data;
}
export interface AuthInfo { ownerId: string; sessionId: string; email: string; displayName: string; lastAuthAt: Date }
declare module 'fastify' { interface FastifyRequest { auth?: AuthInfo } }

export function requireAuth(req: FastifyRequest): AuthInfo {
  if (!req.auth) throw unauthorized();
  return req.auth;
}
export function tenantOf(req: FastifyRequest): Tenant {
  const a = requireAuth(req);
  const businessId = (req.params as { businessId?: string }).businessId;
  if (!businessId || !/^[0-9a-f-]{36}$/i.test(businessId)) throw badRequest('Neispravan biznis.');
  return { businessId, ownerId: a.ownerId };
}
export function recentAuth(req: FastifyRequest, minutes = 15) {
  const a = requireAuth(req);
  return Date.now() - a.lastAuthAt.getTime() < minutes * 60_000;
}
export const uuid = z.string().uuid();
export const idParams = z.object({ businessId: uuid, id: uuid });

/** Tiny fixed-window rate limiter (in-memory; adequate for single-instance local MVP). */
const buckets = new Map<string, { n: number; reset: number }>();
export function rateLimit(key: string, max: number, windowMs: number) {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || b.reset < now) { buckets.set(key, { n: 1, reset: now + windowMs }); return true; }
  b.n++;
  return b.n <= max;
}
export function resetRateLimits() { buckets.clear(); }
