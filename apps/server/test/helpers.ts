import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { config } from '../src/config.js';
import { resetRateLimits } from '../src/lib/http.js';

let appP: Promise<FastifyInstance> | null = null;
export const getApp = () => (appP ??= buildApp().then(async (a) => { await a.ready(); return a; }));

let n = 0;
export const uniq = (p = 'x') => `${p}${Date.now().toString(36)}${(n++).toString(36)}`;
export const PASSWORD = 'Test-lozinka-123!';

/** A logged-in synthetic owner with a CSRF-correct request helper. */
export class Owner {
  cookie = '';
  constructor(public app: FastifyInstance, public email: string) {}
  async req<T = any>(method: string, url: string, body?: unknown, extra: Record<string, string> = {}) {
    const r = await this.app.inject({ method: method as any, url, payload: body === undefined ? undefined : JSON.stringify(body),
      headers: { cookie: this.cookie, 'x-mm-csrf': '1', origin: config.webOrigin, ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...extra } });
    const setC = r.headers['set-cookie']; if (setC) { const c = (Array.isArray(setC) ? setC : [setC]).find((x) => x.startsWith('mm_session=')); if (c) this.cookie = c.split(';')[0]; }
    let json: any = null; try { json = r.json(); } catch { /* not json */ }
    return { status: r.statusCode, body: json as T, raw: r };
  }
  get = <T = any>(u: string) => this.req<T>('GET', u);
  post = <T = any>(u: string, b: unknown = {}) => this.req<T>('POST', u, b);
  patch = <T = any>(u: string, b: unknown = {}) => this.req<T>('PATCH', u, b);
  put = <T = any>(u: string, b: unknown) => this.req<T>('PUT', u, b);
  del = <T = any>(u: string, b?: unknown) => this.req<T>('DELETE', u, b);
}

export async function newOwner(app?: FastifyInstance) {
  resetRateLimits();
  const a = app ?? await getApp();
  const o = new Owner(a, `${uniq('vlasnik')}@test.local`);
  const r = await o.post('/api/auth/register', { email: o.email, password: PASSWORD, displayName: 'Test Vlasnik' });
  if (r.status !== 200) throw new Error(`register failed ${r.status} ${JSON.stringify(r.body)}`);
  return o;
}

export async function newBusiness(o: Owner, p: { name?: string; modes?: string[]; industry?: string } = {}) {
  const r = await o.post('/api/businesses', { name: p.name ?? uniq('Test Biznis '), modes: p.modes ?? ['service'], industry: p.industry ?? 'beauty' });
  if (r.status !== 200) throw new Error(`business failed ${r.status} ${JSON.stringify(r.body)}`);
  return { id: r.body.id as string, slug: r.body.slug as string, base: `/api/b/${r.body.id}` };
}

/** Seed confirmed facts through the owner onboarding endpoint (synthetic). */
export async function onboard(o: Owner, base: string) {
  const r = await o.post(`${base}/brain/onboarding`, {
    description: 'Sintetički test salon za automatske testove.', tagline: 'Test slogan',
    services: [{ name: 'Šišanje', price: '1.500' }, { name: 'Farbanje', price: '4.000' }],
    hours: { mon: { open: '09:00', close: '17:00' }, sat: { open: '09:00', close: '13:00' }, sun: { closed: true } },
    address: 'Test ulica 1', city: 'Testgrad', phone: '+381 60 000 0000', email: 'kontakt@test.local',
    faq: [{ q: 'Da li radite nedeljom?', a: 'Ne, nedeljom ne radimo.' }],
  });
  if (r.status !== 200) throw new Error(`onboarding failed ${JSON.stringify(r.body)}`);
}
