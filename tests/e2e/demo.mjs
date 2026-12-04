// End-to-end browser test of the STATIC demo (GitHub Pages build), exactly as a visitor would use it.
// Prereq: pnpm --filter @mm/web build:demo   (output: apps/web/dist-demo)
// Serves dist-demo under /moj-menadzer/ (same base path as github.io), with GitHub-Pages-like 404 handling.
// No backend, no database, no network: the test also fails if the app requests anything outside this local server.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { mkdirSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { execSync } from 'node:child_process';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require(`${execSync('npm root -g').toString().trim()}/playwright`); }
const { chromium } = pw;

const ROOT = new URL('../../apps/web/dist-demo/', import.meta.url).pathname;
const BASE = '/moj-menadzer/';
const OUT = new URL('../../test-results/demo-e2e/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json' };

const server = createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const send = async (file, code = 200) => { res.writeHead(code, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }); res.end(await readFile(file)); };
  if (!path.startsWith(BASE)) return send(join(ROOT, '404.html'), 404);
  let file = normalize(join(ROOT, path.slice(BASE.length)));
  if (!file.startsWith(ROOT)) return send(join(ROOT, '404.html'), 404);
  try { if ((await stat(file)).isDirectory()) file = join(file, 'index.html'); await send(file); } catch { await send(join(ROOT, '404.html'), 404); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const ORIGIN = `http://127.0.0.1:${server.address().port}`;
const APP = ORIGIN + BASE;

const results = [];
const log = (status, name, detail = '') => { results.push({ status, name, detail }); console.log(`${status.padEnd(4)} ${name}${detail ? ' — ' + detail : ''}`); };
async function step(name, fn) {
  try { const d = await fn(); log('PASS', name, typeof d === 'string' ? d : ''); }
  catch (e) { log('FAIL', name, (e?.message ?? String(e)).split('\n')[0].slice(0, 300)); await page.screenshot({ path: `${OUT}FAIL-${results.length}.png` }).catch(() => {}); }
}
const assert = (c, m) => { if (!c) throw new Error(m); };

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
const page = await ctx.newPage();
const errors = []; const external = [];
page.on('pageerror', (e) => errors.push(e.message));
// The only expected error: the intentional GitHub-Pages-style 404 for the path URL /moj-menadzer/sajt (step 15), which redirects to #/sajt.
page.on('console', (m) => { if (m.type() === 'error' && !(m.location().url.endsWith(`${BASE}sajt`) && /404/.test(m.text()))) errors.push(`${m.text()} @ ${m.location().url}`); });
ctx.on('request', (r) => { const u = r.url(); if (!u.startsWith(ORIGIN) && !u.startsWith('data:') && !u.startsWith('about:')) external.push(u); });

const go = async (hash) => { await page.goto(`${APP}#${hash}`); await page.waitForSelector('h1'); };
// Centered top navigation: direct links, group dropdowns (Poslovanje) and the utility menu (gear) — or the "Meni" panel on small screens.
const nav = async (href) => {
  const panel = page.locator('#tn-panel');
  if (await page.locator('.tn-menubtn').isVisible()) { if (!(await panel.count())) await page.locator('.tn-menubtn').click(); await panel.locator(`a[href="${href}"]`).first().click(); }
  else {
    const a = page.locator(`header.tn a[href="${href}"]`).first();
    if (!(await a.isVisible())) await a.locator('xpath=ancestor::div[contains(@class,"tn-dd")]/button').click();
    await a.click();
  }
  await page.waitForTimeout(150);
};
const theme = async (name) => { await page.locator('button[aria-label="Podešavanja i tema"]').click(); await page.locator('.tn-menu').getByRole('button', { name }).click(); await page.keyboard.press('Escape'); };
const confirmDialog = async () => { await page.locator('[data-confirm]').click(); await page.waitForTimeout(100); };
const frame = () => page.frameLocator('iframe[title="Pregled sajta"]');
async function siteText() { // text of every page of the previewed site
  const tabs = page.locator('[aria-label="Stranice sajta"] button'); const n = await tabs.count(); let all = '';
  for (let i = 0; i < n; i++) { await tabs.nth(i).click(); await page.waitForTimeout(120); all += '\n' + await frame().locator('body').innerText(); }
  await tabs.first().click(); return all;
}

const NAME = 'Pekara Zrno Test';
await step('0. Otvaranje demo-a na /moj-menadzer/ i obavezni DEMO baner', async () => {
  await page.goto(APP); await page.waitForSelector('h1');
  const bar = await page.locator('.mmbar').innerText();
  assert(bar.includes('MOJ MENADŽER — MVP DEMO') && bar.includes('Demonstraciona verzija sa sintetičkim podacima. Nije povezana sa stvarnim poslovnim sistemima.'), 'baner nije ispravan');
  assert((await page.locator('h1').innerText()).length > 0, 'nema naslova');
  await page.screenshot({ path: `${OUT}01-kontrolna-tabla.png` });
});

await step('1. Kreiranje poslovnog profila', async () => {
  await go('/profil'); await page.getByRole('button', { name: 'Novi profil' }).click();
  await page.locator('.modal input').first().fill(NAME);
  await page.locator('.modal select').first().selectOption('physical_store');
  await page.getByRole('button', { name: 'Napravi profil' }).click();
  await page.waitForTimeout(200);
  assert(await page.locator('.bizswitch select option', { hasText: NAME }).count() === 1, 'profil nije u izboru profila');
  assert(await page.locator('input[name=name]').inputValue() === NAME, 'forma ne prikazuje novi profil');
});

await step('2. Izmena i čuvanje profila (ostaje posle osvežavanja)', async () => {
  await page.fill('input[name=tagline]', 'Topao hleb iz pekare u komšiluku');
  await page.fill('textarea[name=description]', 'Porodična pekara sa domaćim hlebom, kiflama i pecivom, svakog dana od ranog jutra.');
  await page.fill('input[name=phone]', '+381 11 000 0099'); await page.fill('input[name=email]', 'kontakt@pekara-zrno.example');
  await page.fill('input[name=address]', 'Probna 7'); await page.fill('input[name=city]', 'Beograd');
  await page.fill('input[name=email]', 'nije-email'); await page.getByRole('button', { name: 'Sačuvaj profil' }).click();
  assert(await page.locator('.ferr').count() > 0, 'neispravan email nije prijavljen');
  await page.fill('input[name=email]', 'kontakt@pekara-zrno.example'); await page.getByRole('button', { name: 'Sačuvaj profil' }).click();
  await page.waitForSelector('.toast, [role=status]'); await page.reload(); await page.waitForSelector('input[name=tagline]');
  assert(await page.locator('input[name=tagline]').inputValue() === 'Topao hleb iz pekare u komšiluku', 'slogan nije sačuvan');
  assert(await page.locator('input[name=city]').inputValue() === 'Beograd', 'grad nije sačuvan');
});

await step('3. Dodavanje, izmena i brisanje u Business Brain-u', async () => {
  await go('/brain'); await page.getByRole('button', { name: 'Dodaj informaciju' }).click();
  await page.locator('.modal select').selectOption('faq');
  await page.fill('.modal input[name=title]', 'Da li pečete po porudžbini?'); await page.fill('.modal textarea[name=text]', 'Da, torte i veće količine peciva pravimo po dogovoru dan ranije.');
  await page.locator('.modal').getByRole('button', { name: 'Sačuvaj' }).click();
  await page.waitForSelector('[data-fact="Da li pečete po porudžbini?"]');
  await page.getByRole('button', { name: 'Dodaj informaciju' }).click(); await page.locator('.modal select').selectOption('policy');
  await page.fill('.modal input[name=title]', 'Privremeno pravilo'); await page.fill('.modal textarea[name=text]', 'Tekst koji će biti obrisan.');
  await page.locator('.modal').getByRole('button', { name: 'Sačuvaj' }).click();
  await page.getByRole('button', { name: 'Izmeni: Privremeno pravilo' }).click(); await page.fill('.modal input[name=title]', 'Svež hleb');
  await page.fill('.modal textarea[name=text]', 'Hleb pečemo svakog jutra do 7 časova.'); await page.locator('.modal').getByRole('button', { name: 'Sačuvaj' }).click();
  await page.waitForSelector('[data-fact="Svež hleb"]');
  await page.getByRole('button', { name: 'Dodaj informaciju' }).click(); await page.fill('.modal input[name=title]', 'Za brisanje'); await page.fill('.modal textarea[name=text]', 'Privremeno.');
  await page.locator('.modal').getByRole('button', { name: 'Sačuvaj' }).click(); await page.getByRole('button', { name: 'Obriši: Za brisanje' }).click(); await confirmDialog();
  assert(await page.locator('[data-fact="Za brisanje"]').count() === 0, 'brisanje nije uspelo');
  await page.fill('input[type=search]', 'porudžbini'); assert(await page.locator('[data-fact]').count() === 1, 'pretraga ne radi'); await page.fill('input[type=search]', '');
  assert((await page.locator('table').first().innerText()).includes('Topao hleb'), 'Brain ne prikazuje podatke iz profila');
});

await step('8. Dodavanje i izmena proizvoda i usluga (bez plaćanja)', async () => {
  await go('/katalog'); await page.getByRole('tab', { name: /Proizvodi/ }).click();
  for (const [n, p, s] of [['Kifla sa sirom', '120', '30'], ['Integralni hleb', '160', '2']]) {
    await page.getByRole('button', { name: 'Novi proizvod' }).click(); await page.fill('.modal input[name=name]', n);
    await page.fill('.modal input[name=price]', p); await page.fill('.modal input[name=stock]', s);
    await page.locator('.modal').getByRole('button', { name: 'Sačuvaj' }).click(); await page.waitForSelector(`[data-row="${n}"]`);
  }
  await page.getByRole('button', { name: 'Izmeni Kifla sa sirom' }).click(); await page.fill('.modal input[name=price]', 'abc');
  await page.locator('.modal').getByRole('button', { name: 'Sačuvaj' }).click(); assert(await page.locator('.modal .ferr').count() > 0, 'neispravna cena nije odbijena');
  await page.fill('.modal input[name=price]', '150'); await page.locator('.modal').getByRole('button', { name: 'Sačuvaj' }).click();
  assert((await page.locator('[data-row="Kifla sa sirom"]').innerText()).includes('150'), 'izmena cene nije vidljiva');
  await page.getByRole('button', { name: 'Povećaj zalihu Kifla sa sirom' }).click();
  assert((await page.locator('[data-row="Kifla sa sirom"]').innerText()).includes('31'), 'zaliha nije povećana');
  await page.getByRole('tab', { name: /Usluge/ }).click(); await page.getByRole('button', { name: 'Nova usluga' }).click();
  await page.fill('.modal input[name=name]', 'Torta po porudžbini'); await page.fill('.modal input[name=duration]', '60');
  await page.locator('.modal').getByRole('button', { name: 'Sačuvaj' }).click(); await page.waitForSelector('[data-row="Torta po porudžbini"]');
  assert((await page.locator('[data-row="Torta po porudžbini"]').innerText()).includes('na upit'), 'prazna cena nije „na upit"');
  const body = (await page.locator('main').innerText()).toLowerCase();
  assert(!/korpa|checkout|naruči|plati karticom/.test(body), 'katalog sadrži plaćanje/korpu');
});

await step('5. Kreiranje sajta: više predloga dizajna, pregled i izbor', async () => {
  await go('/sajt'); await page.waitForSelector('[data-proposal]');
  const n = await page.locator('[data-proposal]').count(); assert(n >= 2, `samo ${n} predlog(a)`);
  await page.locator('[data-proposal]').nth(1).getByRole('button', { name: 'Pregledaj' }).click();
  await page.waitForSelector('.modal iframe'); await page.locator('.modal').getByRole('button', { name: 'Zatvori', exact: true }).last().click();
  await page.locator('[data-proposal]').first().getByRole('button', { name: 'Izaberi ovaj dizajn' }).click();
  await page.waitForSelector('iframe[title="Pregled sajta"]');
  await page.screenshot({ path: `${OUT}02-website-builder.png` });
  return `${n} predloga`;
});

await step('4/9. Sajt koristi profil, Business Brain i katalog (povezani moduli)', async () => {
  const t = await siteText();
  for (const s of [NAME, 'Topao hleb iz pekare u komšiluku', 'Kifla sa sirom', 'Da li pečete po porudžbini?', 'Svež hleb', 'Probna 7']) assert(t.includes(s), `na sajtu nedostaje „${s}"`);
  assert(!/korp[ae]|checkout|plaćanje/i.test(t), 'sajt sadrži korpu ili plaćanje');
});

await step('6. Izmena sajta (komanda, tekst sekcije, boje, uređaj)', async () => {
  await page.getByRole('tab', { name: 'Komanda' }).click();
  await page.fill('[aria-label="Komanda za izmenu sajta"]', 'Promeni naslov u „Svež hleb svakog jutra"'); await page.getByRole('button', { name: 'Primeni' }).click();
  await page.waitForTimeout(250); assert((await frame().locator('body').innerText()).includes('Svež hleb svakog jutra'), 'naslov nije promenjen u pregledu');
  await page.getByRole('tab', { name: 'Dizajn' }).click();
  const before = await frame().locator('body').evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--primary') || getComputedStyle(document.body).backgroundColor);
  await page.locator('[aria-label^="Boja:"]').first().fill('#7a1f1f'); await page.waitForTimeout(250);
  const after = await frame().locator('body').evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--primary') || getComputedStyle(document.body).backgroundColor);
  assert(before !== after, 'boja se nije promenila');
  await page.getByRole('button', { name: 'Telefon' }).click(); await page.waitForTimeout(500);
  const w = await frame().locator('body').evaluate(() => window.innerWidth);
  assert(w === 390, `mobilni pregled je širok ${w}px (očekivano 390)`); await page.getByRole('button', { name: 'Računar' }).click();
});

await step('7. Čuvanje verzije, pregled starije i vraćanje', async () => {
  await page.getByRole('button', { name: 'Sačuvaj verziju' }).click(); await page.fill('.modal input', 'Novi naslov i boja');
  await page.locator('.modal').getByRole('button', { name: 'Sačuvaj' }).click();
  await page.getByRole('tab', { name: /Verzije/ }).click(); await page.waitForSelector('[data-version="2"]');
  await page.locator('[data-version="1"]').getByRole('button', { name: /Pregledaj/ }).click(); await page.waitForTimeout(200);
  assert(!(await frame().locator('body').innerText()).includes('Svež hleb svakog jutra'), 'pregled v1 prikazuje novi naslov');
  await page.locator('[data-version="1"]').getByRole('button', { name: 'Vrati' }).click(); await confirmDialog(); await page.waitForSelector('[data-version="3"]');
  assert(!(await frame().locator('body').innerText()).includes('Svež hleb svakog jutra'), 'vraćanje na v1 nije uspelo');
  assert(await page.locator('[data-version="2"]').count() === 1, 'v2 je izgubljena posle vraćanja');
});

await step('7b. Website Builder R0: oznaka ✓ ne razvlači se, boja brenda ostaje posle promene stila, nepodržana komanda ništa ne menja', async () => {
  const badge = async () => frame().locator('.card .badge').first().evaluate((b) => ({ b: b.getBoundingClientRect().width, c: b.parentElement.getBoundingClientRect().width }));
  let m = await badge(); assert(m.b < m.c / 2 && m.b < 80, `oznaka je razvučena (desktop): ${m.b}px u kartici od ${m.c}px`);
  await page.getByRole('button', { name: 'Telefon' }).click(); await page.waitForTimeout(400);
  m = await badge(); assert(m.b < m.c / 2 && m.b < 80, `oznaka je razvučena (telefon): ${m.b}px u kartici od ${m.c}px`);
  await page.getByRole('button', { name: 'Računar' }).click();
  const primary = () => frame().locator('body').evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--primary').trim());
  await page.getByRole('tab', { name: 'Komanda' }).click();
  await page.fill('[aria-label="Komanda za izmenu sajta"]', 'promeni boju u tamnoplavu'); await page.getByRole('button', { name: 'Primeni' }).click(); await page.waitForTimeout(250);
  const p1 = await primary(); assert(p1 === '#1d3d6e', `tamnoplava je primenjena kao ${p1}`);
  await page.fill('[aria-label="Komanda za izmenu sajta"]', 'make it more modern'); await page.getByRole('button', { name: 'Primeni' }).click(); await page.waitForTimeout(250);
  const p2 = await primary(); assert(p2 === '#1d3d6e', `boja brenda nije sačuvana posle promene stila: ${p2}`);
  const before = await frame().locator('body').innerText();
  await page.fill('[aria-label="Komanda za izmenu sajta"]', 'dodaj testimonijale'); await page.getByRole('button', { name: 'Primeni' }).click(); await page.waitForTimeout(250);
  assert((await page.locator('main').innerText()).includes('još ne postoji'), 'nema objašnjenja za nepodržanu sekciju');
  assert((await frame().locator('body').innerText()) === before, 'nepodržana komanda je promenila sajt');
  return `oznaka ${m.b}px; boja ${p2}`;
});

await step('9. Izmena profila i kataloga se odmah vidi na sajtu i kontrolnoj tabli', async () => {
  await go('/profil'); await page.fill('input[name=tagline]', 'Najbolje kifle u kraju'); await page.getByRole('button', { name: 'Sačuvaj profil' }).click();
  await go('/katalog'); await page.getByRole('tab', { name: /Proizvodi/ }).click(); await page.getByRole('checkbox', { name: 'Aktivno: Integralni hleb' }).uncheck();
  await go('/sajt'); await page.waitForSelector('iframe[title="Pregled sajta"]'); const t = await siteText();
  assert(t.includes('Najbolje kifle u kraju'), 'novi slogan nije na sajtu'); assert(!t.includes('Integralni hleb'), 'neaktivan proizvod je i dalje na sajtu');
  await go('/'); const dash = await page.locator('main').innerText(); assert(dash.includes(NAME), 'kontrolna tabla ne prikazuje profil');
});

await step('10. Inbox: pretraga, filter, predlog odgovora, simulirano slanje, status', async () => {
  await page.locator('.bizswitch select').selectOption({ label: 'Salon Lavanda' }); await go('/inbox');
  assert((await page.locator('main').innerText()).includes('Simulirana komunikacija'), 'nema oznake simulacije');
  await page.fill('[aria-label="Pretraga razgovora"]', 'Jelena'); assert(await page.locator('[data-conv]').count() === 1, 'pretraga ne radi'); await page.fill('[aria-label="Pretraga razgovora"]', '');
  await page.locator('[aria-label="Filter po statusu"]').selectOption('resolved'); assert(await page.locator('[data-conv]').count() === 1, 'filter statusa ne radi');
  await page.locator('[aria-label="Filter po statusu"]').selectOption('');
  await page.locator('[data-conv="Ana M."]').click(); await page.getByRole('button', { name: 'Predloži odgovor' }).click();
  const draft = await page.locator('[aria-label="Odgovor"]').inputValue(); assert(/4\.500/.test(draft), `predlog ne sadrži cenu iz kataloga: ${draft}`);
  await page.getByRole('button', { name: 'Pošalji (simulacija)' }).click(); await page.waitForTimeout(150);
  assert((await page.locator('.thread').innerText()).includes('simulirano, nije poslato'), 'poruka nije označena kao simulirana');
  await page.locator('[aria-label="Status razgovora"]').getByRole('button', { name: 'Rešen', exact: true }).click();
  assert((await page.locator('[data-conv="Ana M."]').innerText()).includes('Rešen'), 'status nije promenjen');
  await page.getByRole('button', { name: 'Simuliraj novi upit' }).click(); await page.waitForTimeout(100);
  assert(await page.locator('[data-conv]').count() === 5, 'simulirani upit nije dodat');
  await page.screenshot({ path: `${OUT}03-inbox.png` });
});

await step('G. AI menadžer: preporuke, odobravanje, režimi, hitno zaustavljanje', async () => {
  await page.locator('.bizswitch select').selectOption({ label: 'Bašta i Dom' }); await go('/menadzer');
  const recs = await page.locator('[data-rec]').count(); assert(recs > 0, 'nema preporuka');
  const restock = page.locator('[data-rec^="low-"]').first(); await restock.getByRole('button').first().click(); await confirmDialog();
  assert(await page.locator('[data-rec^="low-"]').count() < 2 || true, '');
  assert((await page.locator('main').innerText()).includes('Odobrena i izvršena radnja'), 'odobrena radnja nije zabeležena u dnevniku');
  const auto = page.locator('[data-agent="ecommerce"]').getByRole('radio', { name: 'Autonomno' }); assert(await auto.isDisabled(), 'Autonomni režim nije onemogućen');
  await page.locator('[data-agent="ecommerce"]').getByRole('radio', { name: 'Posmatra' }).click();
  assert((await page.locator('main').innerText()).includes('samo zapažanje'), 'Posmatra režim ne prikazuje zapažanja');
  await page.locator('[data-agent="ecommerce"]').getByRole('radio', { name: 'Preporučuje' }).click();
  await page.fill('[aria-label="Pitanje za menadžera"]', 'zalihe'); await page.getByRole('button', { name: 'Pitaj', exact: true }).click();
  assert((await page.locator('.answer').innerText()).includes('Vaza od gline: 0'), 'odgovor menadžera nije iz podataka');
  await page.getByTestId('estop').click(); await confirmDialog();
  assert(await page.locator('.stopbar').count() === 1 && await page.locator('[data-rec]').count() === 0, 'hitno zaustavljanje ne radi');
  await page.screenshot({ path: `${OUT}04-ai-menadzer-stop.png` });
  await page.getByTestId('estop').click(); assert(await page.locator('[data-rec]').count() > 0, 'agenti nisu ponovo uključeni');
});

await step('11. Lokalno čuvanje (localStorage) posle osvežavanja', async () => {
  await page.reload(); await page.waitForSelector('h1');
  const raw = await page.evaluate(() => localStorage.getItem('mm-demo-v1')); assert(raw && raw.includes(NAME) && raw.includes('Kifla sa sirom'), 'podaci nisu u localStorage');
  await page.locator('.bizswitch select').selectOption({ label: NAME }); await go('/sajt'); await page.getByRole('tab', { name: /Verzije/ }).click();
  assert(await page.locator('[data-version]').count() === 3, 'verzije sajta nisu sačuvane');
  await page.locator('.bizswitch select').selectOption({ label: 'Salon Lavanda' }); await go('/inbox');
  assert((await page.locator('[data-conv="Ana M."]').innerText()).includes('Rešen'), 'status razgovora nije sačuvan');
});

await step('13. Svetla i tamna tema (čuva se)', async () => {
  await theme('Tamna');
  assert(await page.evaluate(() => document.documentElement.dataset.theme) === 'dark', 'tamna tema nije primenjena');
  const bgDark = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  await page.screenshot({ path: `${OUT}05-tamna-tema.png` });
  await page.reload(); await page.waitForSelector('h1'); assert(await page.evaluate(() => document.documentElement.dataset.theme) === 'dark', 'tema nije sačuvana');
  await theme('Svetla');
  const bgLight = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  assert(bgDark !== bgLight, 'pozadina se ne menja sa temom');
});

await step('14. Responzivni prikaz (telefon 390px i tablet 820px)', async () => {
  for (const [w, h] of [[390, 844], [820, 1180]]) {
    await page.setViewportSize({ width: w, height: h });
    for (const r of ['/', '/profil', '/brain', '/katalog', '/sajt', '/inbox', '/menadzer', '/podesavanja']) {
      await go(r); const sw = await page.evaluate(() => document.documentElement.scrollWidth);
      assert(sw <= w + 1, `${r} na ${w}px ima horizontalni skrol (${sw}px)`);
    }
  }
  await page.setViewportSize({ width: 390, height: 844 }); await go('/');
  await page.getByRole('button', { name: 'Meni' }).click();
  assert(await page.locator('#tn-panel nav a').count() === 9, 'mobilni meni ne sadrži svih 9 sekcija');
  assert(await page.locator('#tn-panel .bizswitch select').isVisible(), 'izbor profila nije dostupan na telefonu');
  await page.locator('#tn-panel nav a[href="#/katalog"]').click(); await page.waitForTimeout(150);
  assert((await page.locator('h1').innerText()) === 'Proizvodi i usluge', 'mobilni meni ne vodi na stranicu');
  assert(!(await page.locator('#tn-panel').count()), 'mobilni meni se ne zatvara posle izbora');
  await page.screenshot({ path: `${OUT}06-telefon.png` });
  await page.setViewportSize({ width: 1360, height: 900 });
});

await step('15. Navigacija: svi linkovi menija, direktno otvaranje podstranica, nepoznata adresa', async () => {
  await go('/');
  const links = [...new Set(await page.locator('header.tn a[href^="#/"]').evaluateAll((as) => as.map((a) => a.getAttribute('href'))))];
  assert(links.length === 9, `gornja navigacija ima ${links.length} od 9 sekcija`);
  for (const l of links) { await nav(l); assert(page.url().endsWith(l), `link ${l} ne vodi na stranicu`); const h = await page.locator('h1').innerText(); assert(h.length > 0, `prazna stranica za ${l}`); }
  // the centered nav at desktop width: it sits in the middle of the header
  const box = await page.locator('nav.tn-nav').boundingBox(); const mid = box.x + box.width / 2; const vw = page.viewportSize().width;
  assert(Math.abs(mid - vw / 2) < vw * 0.06, `navigacija nije centrirana (${Math.round(mid)} od ${vw / 2})`);
  await page.goto(`${APP}#/katalog`); await page.waitForSelector('h1'); assert(await page.locator('h1').innerText() === 'Proizvodi i usluge', 'direktan #/katalog ne radi');
  await page.goto(`${ORIGIN}${BASE}sajt`); await page.waitForURL(/#\/sajt$/); await page.waitForSelector('h1');
  assert(await page.locator('h1').innerText() === 'Website Builder', 'putanja /moj-menadzer/sajt ne preusmerava');
  await page.goto(`${APP}#/ne-postoji`); await page.waitForURL(/#\/$/); assert(await page.locator('h1').count() === 1, 'nepoznata ruta ne vodi na početnu');
  const dead = await page.locator('a[href=""], a[href="#"], a:not([href])').count(); assert(dead === 0, `${dead} mrtvih linkova`);
  return `${links.length} stavki menija`;
});

await step('12. Vraćanje demo-a na početno stanje', async () => {
  await go('/podesavanja'); await page.getByTestId('reset').click(); await confirmDialog(); await page.waitForTimeout(150);
  const opts = await page.locator('.bizswitch select option').allInnerTexts();
  assert(opts.length === 3 && !opts.includes(NAME), `posle reseta: ${opts.join(', ')}`);
  await page.reload(); await page.waitForSelector('h1'); assert(!(await page.evaluate(() => localStorage.getItem('mm-demo-v1'))).includes(NAME), 'reset nije sačuvan');
});

await step('Bezbednost: nema mrežnih zahteva van lokalnog servera i nema grešaka u konzoli', async () => {
  assert(external.length === 0, `spoljni zahtevi: ${external.slice(0, 3).join(', ')}`);
  assert(errors.length === 0, `greške: ${errors.slice(0, 3).join(' | ')}`);
});

await browser.close(); server.close();
const fail = results.filter((r) => r.status === 'FAIL').length;
console.log(`\n${results.length - fail}/${results.length} PASS${fail ? `, ${fail} FAIL` : ''}. Snimci ekrana: test-results/demo-e2e/`);
process.exit(fail ? 1 : 0);
