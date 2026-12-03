import { describe, it, expect, beforeAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { getApp, newOwner, newBusiness, PASSWORD, uniq } from './helpers.js';
import { config } from '../src/config.js';
import { resetRateLimits } from '../src/lib/http.js';

let app: FastifyInstance;
beforeAll(async () => { app = await getApp(); });

describe('auth & API protection', () => {
  it('rejects unauthenticated API calls', async () => {
    const r = await app.inject({ method: 'GET', url: '/api/businesses' });
    expect(r.statusCode).toBe(401);
  });
  it('requires the CSRF header and an allowed Origin on mutating requests', async () => {
    const o = await newOwner();
    const noCsrf = await app.inject({ method: 'POST', url: '/api/businesses', headers: { cookie: o.cookie, origin: config.webOrigin, 'content-type': 'application/json' }, payload: '{}' });
    expect(noCsrf.statusCode).toBe(403);
    const badOrigin = await o.req('POST', '/api/businesses', { name: 'X biznis', modes: ['service'], industry: 'beauty' }, { origin: 'https://evil.example' });
    expect(badOrigin.status).toBe(403);
  });
  it('validates input and returns readable Serbian errors (no stack traces)', async () => {
    const o = await newOwner();
    const r = await o.post('/api/businesses', { name: '', modes: ['nepostojeci'], industry: 'beauty' });
    expect(r.status).toBe(400);
    expect(JSON.stringify(r.body)).not.toMatch(/at .*\.ts:\d+/);
    const bad = await app.inject({ method: 'POST', url: '/api/auth/login', headers: { 'content-type': 'application/json', 'x-mm-csrf': '1', origin: config.webOrigin }, payload: '{bad json' });
    expect(bad.statusCode).toBe(400);
  });
  it('session cookie is httpOnly + SameSite=Strict; logout invalidates it', async () => {
    resetRateLimits();
    const email = `${uniq('a')}@test.local`;
    const r = await app.inject({ method: 'POST', url: '/api/auth/register', headers: { 'content-type': 'application/json', 'x-mm-csrf': '1', origin: config.webOrigin }, payload: JSON.stringify({ email, password: PASSWORD, displayName: 'A' }) });
    const c = String(r.headers['set-cookie']);
    expect(c).toMatch(/HttpOnly/i); expect(c).toMatch(/SameSite=Strict/i);
    expect(c).toMatch(/;\s*Secure/i); // test env sets an https MM_API_ORIGIN (like the online preview)
    const cookie = c.split(';')[0];
    await app.inject({ method: 'POST', url: '/api/auth/logout', headers: { cookie, 'x-mm-csrf': '1', origin: config.webOrigin } });
    const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie } });
    expect(me.statusCode).toBe(401);
  });
  it('wrong password and unknown email return the same generic error', async () => {
    const o = await newOwner();
    const h = { 'content-type': 'application/json', 'x-mm-csrf': '1', origin: config.webOrigin };
    const a = await app.inject({ method: 'POST', url: '/api/auth/login', headers: h, payload: JSON.stringify({ email: o.email, password: 'pogresna-lozinka' }) });
    const b = await app.inject({ method: 'POST', url: '/api/auth/login', headers: h, payload: JSON.stringify({ email: 'nema@test.local', password: 'pogresna-lozinka' }) });
    expect(a.statusCode).toBe(401); expect(b.statusCode).toBe(401);
    expect(a.json().message).toBe(b.json().message);
  });
  it('rate-limits login attempts', async () => {
    resetRateLimits();
    const h = { 'content-type': 'application/json', 'x-mm-csrf': '1', origin: config.webOrigin };
    let last = 0;
    for (let i = 0; i < 12; i++) last = (await app.inject({ method: 'POST', url: '/api/auth/login', headers: h, payload: JSON.stringify({ email: 'flood@test.local', password: 'x' }) })).statusCode;
    expect(last).toBe(429);
    resetRateLimits();
  });
  it('weak passwords are rejected', async () => {
    resetRateLimits();
    const r = await app.inject({ method: 'POST', url: '/api/auth/register', headers: { 'content-type': 'application/json', 'x-mm-csrf': '1', origin: config.webOrigin }, payload: JSON.stringify({ email: `${uniq('w')}@test.local`, password: 'kratka', displayName: 'W' }) });
    expect(r.statusCode).toBe(400);
  });
  it('sets security headers', async () => {
    const r = await app.inject({ method: 'GET', url: '/api/health' });
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['x-frame-options'] ?? r.headers['content-security-policy']).toBeTruthy();
  });
  it('re-authentication: wrong password refused, correct accepted', async () => {
    const o = await newOwner();
    expect((await o.post('/api/auth/reauth', { password: 'pogresna' })).status).toBe(401);
    expect((await o.post('/api/auth/reauth', { password: PASSWORD })).status).toBe(200);
  });
  it('deleting a business requires recent re-auth and the exact name', async () => {
    const o = await newOwner(); const b = await newBusiness(o, { name: 'Brisanje Test' });
    await o.app.inject({ method: 'GET', url: '/api/health' });
    // registration counts as a fresh login → recent; wrong name is refused
    expect((await o.del(b.base, { confirmName: 'pogresno' })).status).toBe(403);
    expect((await o.del(b.base, { confirmName: 'Brisanje Test' })).status).toBe(200);
    expect((await o.get(b.base)).status).toBe(404);
  });
});
