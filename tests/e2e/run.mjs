// End-to-end browser tests (Playwright + Chromium) against the locally running stack.
// Prereq: pnpm db:start && pnpm seed && pnpm build && pnpm start  (and optionally pnpm voice).
// Uses only the synthetic demo data from the seed. Nothing leaves localhost.
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
import { execSync } from 'node:child_process';
let pw; try { pw = require('playwright'); } catch { pw = require(`${execSync('npm root -g').toString().trim()}/playwright`); } // CI installs Playwright globally
const { chromium } = pw;

const APP = process.env.MM_E2E_APP ?? 'http://localhost:4000';
const SITES = process.env.MM_E2E_SITES ?? 'http://localhost:4100';
const DEMO = { email: 'demo@mojmenadzer.local', password: 'Demo-lozinka-2026!' };
const OTHER = { email: 'drugi@mojmenadzer.local', password: 'Demo-lozinka-2026!' };
const OUT = new URL('../../test-results/e2e/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
const results = [];
const log = (status, name, detail = '') => { results.push({ status, name, detail }); console.log(`${status.padEnd(4)} ${name}${detail ? ' — ' + detail : ''}`); };
async function step(name, fn) {
  try { const d = await fn(); log(d === 'SKIP' || d?.skip ? 'SKIP' : 'PASS', name, d?.skip ?? (typeof d === 'string' && d !== 'SKIP' ? d : '')); }
  catch (e) { log('FAIL', name, (e?.message ?? String(e)).split('\n')[0].slice(0, 300)); }
}
const assert = (c, m) => { if (!c) throw new Error(m); };

const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, permissions: ['microphone'] });
const page = await ctx.newPage();
const errors = []; page.on('pageerror', (e) => errors.push(e.message));
page.on('dialog', async (d) => { const m = d.message(); if (/lozink/i.test(m)) await d.accept(DEMO.password); else await d.accept(); });

async function login(p, who) {
  await p.goto(`${APP}/`); await p.fill('input[type=email]', who.email); await p.fill('input[type=password]', who.password);
  await p.click('button[type=submit]'); await p.waitForLoadState('networkidle');
}
let base = '';
async function openBiz(name) {
  const list = await (await page.request.get(`${APP}/api/businesses`)).json();
  const b = list.find((x) => x.name === name); assert(b, `biznis ${name} ne postoji`);
  base = `${APP}/b/${b.id}`; await page.goto(base); await page.waitForLoadState('networkidle'); return b;
}
const go = async (section) => { await page.goto(`${base}/${section}`); await page.waitForLoadState('networkidle'); await page.waitForTimeout(300); };

await step('prijava demo vlasnika', async () => { await login(page, DEMO); assert(!(await page.locator('input[type=password]').count()), 'forma za prijavu je i dalje prikazana'); });
await step('izbor biznisa (3 sintetička biznisa)', async () => {
  const n = (await (await page.request.get(`${APP}/api/businesses`)).json()).length; assert(n === 3, `očekivano 3, dobijeno ${n}`); await openBiz('Bašta i Dom'); return `${n} biznisa`;
});
await step('navigacija: 15 sekcija, sve se učitavaju bez grešaka', async () => {
  const links = await page.locator('nav.tn-nav a').count(); assert(links >= 15, `linkova u gornjoj navigaciji: ${links}`);
  // every section is reachable by clicking the centered top navigation (direct links or a group dropdown)
  const hrefs = await page.locator('nav.tn-nav a').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
  for (const h of hrefs) {
    const a = page.locator(`nav.tn-nav a[href="${h}"]`);
    if (!(await a.isVisible())) await a.locator('xpath=ancestor::div[contains(@class,"tn-dd")]/button').click();
    await a.click(); await page.waitForURL((u) => u.pathname === h); assert(await page.locator('h1').first().textContent(), `nema naslova: ${h}`);
  }
  const sections = ['', 'menadzer', 'odobrenja', 'inbox', 'kupci', 'marketing', 'sajt', 'prodavnica', 'brain', 'automatizacije', 'ucenje', 'agenti', 'integracije', 'modeli', 'podesavanja'];
  const before = errors.length;
  for (const s of sections) { await go(s); const h1 = await page.locator('h1').first().textContent(); assert(h1, `sekcija ${s} nema naslov`); const alerts = await page.locator('.notice.err[role=alert]').count(); assert(!alerts, `greška u sekciji ${s}`); }
  assert(errors.length === before, `JS greške: ${errors.slice(before).join('; ')}`);
  return `${sections.length} sekcija`;
});
await step('kontrolna tabla prikazuje stvarne podatke', async () => { await go(''); const t = await page.locator('main').innerText(); assert(/narudžb|prihod|odobren/i.test(t), 'nema metrika'); await page.screenshot({ path: OUT + 'dashboard.png' }); });
await step('AI menadžer odgovara i jasno je označen kao deterministički', async () => {
  await go('menadzer'); await page.fill('#mgr', 'kako ide posao?'); await page.click('button:has-text("Pošalji")');
  await page.waitForSelector('.msg.ai', { timeout: 8000 }); const t = await page.locator('main').innerText();
  assert(/nije jezički model/i.test(t), 'nema oznake determinističkog režima'); assert(/Prihod/i.test(t), 'nema izveštaja');
});
await step('odobrenja: AI menadžer → agent traži odobrenje za cenu → vlasnik odobrava → cena promenjena', async () => {
  await go('menadzer'); await page.fill('#mgr', 'promeni cenu "Keramička šolja" na 1900'); await page.click('button:has-text("Pošalji")');
  await page.waitForFunction(() => /E-commerce agent/.test(document.querySelector('main')?.textContent ?? ''), null, { timeout: 8000 });
  await go('odobrenja'); const row = page.locator('.card, tr, li').filter({ hasText: /cen/i }).filter({ has: page.locator('button:has-text("Odobri")') }).last();
  assert(await row.count(), 'zahtev za promenu cene nije na listi odobrenja');
  await row.locator('button:has-text("Odobri")').first().click(); await page.waitForTimeout(1500);
  const prods = (await (await page.request.get(`${base.replace('/b/', '/api/b/')}/products`)).json()).products;
  const p = prods.find((x) => x.name === 'Keramička šolja'); assert(Number(p.price_minor) === 190000, `cena: ${p.price_minor}`); return '1.800 → 1.900 RSD';
});
await step('Website Builder: izmena rečima pravi novu verziju', async () => {
  await go('sajt'); await page.waitForSelector('text=Recite šta da promenim', { timeout: 8000 });
  const vt = async () => Number(/\((\d+)\)/.exec(await page.locator('[role=tab]:has-text("Verzije")').innerText())?.[1] ?? 0);
  const v0 = await vt(); await page.locator('textarea').first().fill('promeni boju u zelenu'); await page.click('button:has-text("Primeni")');
  await page.waitForTimeout(1500); const v1 = await vt(); assert(v1 === v0 + 1, `verzije ${v0} → ${v1}`); await page.screenshot({ path: OUT + 'website-builder.png' }); return `v${v0} → v${v1}`;
});
await step('Website Builder: 3 predloga dizajna za novi sajt', async () => {
  await go('sajt'); await page.click('button:has-text("Novi predlozi")'); await page.click('button:has-text("Napravi predloge")');
  await page.waitForSelector('iframe[title^="Predlog"]', { timeout: 10000 }); await page.waitForTimeout(800);
  const frames = await page.locator('iframe').count(); assert(frames >= 3, `prikazano predloga: ${frames}`); return `${frames} predloga`;
});

let orderNo = '';
await step('prodavnica (lokalni host): korpa → naručivanje → SIMULATOR plaćanja → plaćeno', async () => {
  const s = await ctx.newPage();
  await s.goto(`${SITES}/s/basta-i-dom/`); await s.waitForLoadState('networkidle');
  const add = s.locator('[data-add]:not([disabled])').first(); assert(await add.count(), 'nema dugmeta za dodavanje u korpu'); await add.click();
  await s.goto(`${SITES}/s/basta-i-dom/korpa`); await s.waitForSelector('[data-checkout]:not([hidden])', { timeout: 5000 });
  await s.fill('input[name=name]', 'E2E Sintetički Kupac'); await s.fill('input[name=email]', 'e2e@test.local');
  const rate = s.locator('input[name=rate]').first(); if (await rate.count()) await rate.check();
  if (await s.locator('input[name=street]').isVisible()) { await s.fill('input[name=street]', 'Test ulica 9'); await s.fill('input[name=city]', 'Testgrad'); await s.fill('input[name=postalCode]', '11000'); }
  await s.check('input[name=acceptTerms]'); await s.click('button:has-text("Naruči")');
  await s.waitForURL(/pay-sim/, { timeout: 8000 });
  const html = await s.content(); assert(/SIMULACIJA/.test(html), 'stranica simulatora nije jasno označena'); assert(!/name="(card|cvv|cvc)/i.test(html), 'postoji polje za karticu!');
  await s.screenshot({ path: OUT + 'pay-sim.png' });
  await s.click('button:has-text("uspešno")'); await s.waitForURL((u) => u.href.startsWith(SITES) && u.pathname.includes('/narudzbina/'), { timeout: 8000 }); await s.waitForLoadState('networkidle');
  const t = await s.locator('main').innerText(); orderNo = /#(\d+)/.exec(t)?.[1] ?? ''; assert(/Plaćeno|plaćen/i.test(t), `status nakon plaćanja: ${t.slice(0, 120)}`);
  await s.close(); return `narudžbina #${orderNo}`;
});
await step('narudžbina se vidi vlasniku u aplikaciji', async () => {
  await go('prodavnica'); await page.click('[role=tab]:has-text("Narudžbine")'); await page.waitForTimeout(600);
  assert((await page.locator(`text=#${orderNo}`).count()) > 0, `#${orderNo} nije u listi`);
});
await step('chat na sajtu odgovara iz potvrđenih činjenica', async () => {
  const s = await ctx.newPage(); await s.goto(`${SITES}/s/salon-lavanda/`); const tog = s.locator('[data-chat-toggle]');
  if (!(await tog.count())) { await s.close(); return { skip: 'chat nije uključen na sajtu' }; }
  await tog.click(); await s.fill('#mm-in', 'Koja je vaša adresa?'); await s.press('#mm-in', 'Enter'); await s.waitForTimeout(1500);
  const t = await s.locator('#mm-chat').innerText(); await s.close(); assert(/adres|ulica|Nalazimo/i.test(t), `odgovor: ${t.slice(-150)}`);
});

const voice = await (await page.request.get(`${APP}/api/voice/status`)).json();
await step('glas u aplikaciji (WebRTC, lažni mikrofon pregledača): pozdrav + otkucan unos → odgovor', async () => {
  if (!voice.running) return { skip: 'glasovni servis nije pokrenut (pnpm voice)' };
  await go('modeli'); await page.click('button:has-text("Započni glasovni razgovor")');
  await page.waitForFunction(() => document.querySelectorAll('.chatlog .bubble').length > 0, null, { timeout: 15000 });
  await page.fill('input[aria-label="Otkucajte pitanje"]', 'šta čeka moje odobrenje?'); await page.click('form button:has-text("Pošalji")');
  await page.waitForFunction(() => document.querySelectorAll('.chatlog .bubble').length >= 3, null, { timeout: 15000 });
  const t = await page.locator('.chatlog').innerText(); await page.screenshot({ path: OUT + 'voice-app.png' });
  await page.click('button:has-text("Završi razgovor")'); assert(/odobren|čeka/i.test(t), `transkript: ${t.slice(0, 200)}`);
});
await step('glas na sajtu: uključivanje u Website Builder-u + lokalna objava', async () => {
  await openBiz('Salon Lavanda'); await go('sajt'); await page.waitForSelector('text=Recite šta da promenim', { timeout: 8000 });
  await page.locator('textarea').first().fill('uključi glasovni asistent'); await page.click('button:has-text("Primeni")'); await page.waitForTimeout(1200);
  await page.click('[role=tab]:has-text("Podešavanja")'); const cb = page.locator('label:has-text("Glasovni asistent na sajtu") input'); if (!(await cb.isChecked())) { await cb.click(); await page.waitForFunction(() => [...document.querySelectorAll('label')].find((l) => l.textContent?.includes('Glasovni asistent na sajtu'))?.querySelector('input')?.checked, null, { timeout: 8000 }); }
  await page.click('[role=tab]:has-text("Uređivanje"), [role=tab]:first-child').catch(() => {}); await page.click('button:has-text("Objavi nacrt")'); await page.waitForTimeout(1500);
  const html = await (await page.request.get(`${SITES}/s/salon-lavanda/`)).text(); assert(html.includes('data-voice'), 'dugme za glas nije na objavljenom sajtu');
});
await step('glas na sajtu (WebRTC, lažni mikrofon): povezivanje i stanje', async () => {
  if (!voice.running) return { skip: 'glasovni servis nije pokrenut' };
  const s = await ctx.newPage(); await s.goto(`${SITES}/s/salon-lavanda/`); const vb = s.locator('[data-voice]');
  if (!(await vb.count())) { await s.close(); return { skip: 'glas nije uključen na ovom sajtu' }; }
  await vb.click(); await s.waitForFunction(() => /slušam|govorim|Slušam/i.test(document.querySelector('[data-voice]')?.textContent ?? ''), null, { timeout: 15000 });
  const t = await vb.innerText(); await vb.click(); await s.close(); return t;
});
await step('tamna tema', async () => {
  await go(''); await page.click('button[aria-label^="Nalog:"]'); const sel = page.locator('.tn-menu select').filter({ hasText: /Tamna|tamn/i }).first(); assert(await sel.count(), 'nema izbora teme');
  await sel.selectOption({ label: await sel.locator('option', { hasText: /Tamn/i }).first().innerText() }); await page.waitForTimeout(300);
  const theme = await page.evaluate(() => document.documentElement.dataset.theme); assert(theme === 'dark', `tema: ${theme}`); await page.screenshot({ path: OUT + 'dark.png' });
  if (!(await sel.isVisible())) await page.click('button[aria-label^="Nalog:"]');
  await sel.selectOption({ index: 0 }); await page.keyboard.press('Escape');
});
await step('responsive: telefon (390px) — meni u fioci, bez horizontalnog skrola', async () => {
  const m = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  const p = await m.newPage(); await login(p, DEMO); await p.goto(`${base}/inbox`); await p.waitForLoadState('networkidle');
  const over = await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 2); assert(!over, 'horizontalni skrol');
  await p.click('button:has-text("Meni")'); await p.waitForTimeout(400); assert(await p.locator('#tn-panel nav a').first().isVisible(), 'meni se ne otvara');
  assert(await p.locator('#tn-panel nav a').count() >= 15, 'meni na telefonu ne sadrži sve sekcije');
  await p.locator('#tn-panel nav a', { hasText: 'Business Brain' }).click(); await p.waitForURL(/\/brain$/); await p.waitForTimeout(200); assert(!(await p.locator('#tn-panel').count()), 'meni se ne zatvara posle izbora');
  await p.screenshot({ path: OUT + 'mobile.png' });
  const s = await m.newPage(); await s.goto(`${SITES}/s/basta-i-dom/`); const o2 = await s.evaluate(() => document.documentElement.scrollWidth > innerWidth + 2); assert(!o2, 'sajt ima horizontalni skrol na telefonu');
  await s.screenshot({ path: OUT + 'site-mobile.png' }); await m.close();
});
await step('hitno zaustavljanje: baner, pa nastavak uz lozinku', async () => {
  await go('podesavanja'); await page.click('button:has-text("Zaustavi sve")'); await page.waitForTimeout(1000);
  assert(/zaustav/i.test(await page.locator('body').innerText()), 'nema banera'); await page.click('button:has-text("Nastavi rad")'); await page.waitForTimeout(1500);
  const b = await (await page.request.get(`${base.replace('/b/', '/api/b/')}`)).json(); assert(b.emergency_stop === false, 'nije nastavljeno');
});
await step('izolacija: drugi vlasnik ne vidi biznise demo vlasnika', async () => {
  const c2 = await browser.newContext(); const p2 = await c2.newPage(); await login(p2, OTHER);
  const list = await (await p2.request.get(`${APP}/api/businesses`)).json(); const names = list.map((x) => x.name);
  assert(!names.includes('Salon Lavanda') && !names.includes('Bašta i Dom'), `vidi: ${names}`);
  const r = await p2.request.get(base.replace('/b/', '/api/b/')); assert(r.status() === 404, `HTTP ${r.status()}`); await c2.close(); return names.join(', ');
});

await browser.close();
const pass = results.filter((r) => r.status === 'PASS').length, fail = results.filter((r) => r.status === 'FAIL').length, skip = results.filter((r) => r.status === 'SKIP').length;
console.log(`\nE2E: ${pass} prošlo, ${fail} palo, ${skip} preskočeno. Snimci ekrana: ${OUT}`);
process.exit(fail ? 1 : 0);
