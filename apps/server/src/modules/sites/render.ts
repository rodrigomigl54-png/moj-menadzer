import { escapeHtml as e, formatMoney } from '../../lib/text.js';
import { DAY_SR, type BrainSnapshot } from '../brain/snapshot.js';
import { FONT_STACKS, artSvg, mix } from './design.js';
import type { SiteDoc, Section, Page } from './schema.js';

export interface RenderProduct { id: string; name: string; slug: string; kind: string; description: string; price_minor: number; currency: string; available: number | null; image_media_id: string | null; category_id: string | null }
export interface RenderCtx {
  mode: 'published' | 'preview' | 'proposal'; base: string; origin?: string; brain: BrainSnapshot; products: RenderProduct[];
  chatEnabled: boolean; voiceEnabled: boolean; slug?: string; apiBase?: string; versionLabel?: string;
}

const pageHref = (ctx: RenderCtx, p: Page | string) => ctx.mode === 'proposal' ? '#' : `${ctx.base}${typeof p === 'string' ? p : p.slug}`;
const pad = { compact: '40px', normal: '64px', airy: '96px' };

function css(doc: SiteDoc) {
  const t = doc.theme, c = t.colors;
  return `:root{--bg:${c.bg};--surface:${c.surface};--text:${c.text};--muted:${c.muted};--primary:${c.primary};--on-primary:${c.primaryText};--accent:${c.accent};--border:${c.border};
--radius:${t.radius}px;--pad:${pad[t.density]};--fh:${FONT_STACKS[t.fonts.heading]};--fb:${FONT_STACKS[t.fonts.body]};--scale:${t.scale}}
*{box-sizing:border-box}html{font-size:calc(16px*var(--scale))}body{margin:0;background:var(--bg);color:var(--text);font-family:var(--fb);line-height:1.6}
a{color:var(--primary)}img,svg{max-width:100%;display:block}h1,h2,h3{font-family:var(--fh);line-height:1.2;margin:0 0 .5em}h1{font-size:clamp(2rem,5vw,3.4rem)}h2{font-size:clamp(1.5rem,3.2vw,2.2rem)}
.wrap{max-width:1120px;margin:0 auto;padding:0 20px}.skip{position:absolute;left:-999px}.skip:focus{left:12px;top:12px;background:var(--surface);padding:8px;z-index:99}
header.site{position:sticky;top:0;z-index:20;background:color-mix(in srgb,var(--bg) 92%,transparent);backdrop-filter:blur(6px);border-bottom:1px solid var(--border)}
header.site .wrap{display:flex;align-items:center;gap:16px;min-height:64px;flex-wrap:wrap}.brand{font-family:var(--fh);font-weight:700;font-size:1.2rem;text-decoration:none;color:var(--text);margin-right:auto}
nav.main ul{display:flex;gap:4px;list-style:none;margin:0;padding:0;flex-wrap:wrap}nav.main a{display:block;padding:10px 12px;text-decoration:none;color:var(--text);border-radius:var(--radius)}nav.main a[aria-current=page]{color:var(--primary);font-weight:600}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:44px;padding:10px 20px;border-radius:var(--radius);background:var(--primary);color:var(--on-primary);text-decoration:none;font-weight:600;border:0;cursor:pointer;font:inherit;font-weight:600}
.btn.ghost{background:transparent;color:var(--text);border:1px solid var(--border)}.btn:focus-visible,a:focus-visible,button:focus-visible,input:focus-visible,textarea:focus-visible,select:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
section{padding:var(--pad) 0}section.alt{background:var(--surface)}.muted{color:var(--muted)}.lead{font-size:1.15rem;color:var(--muted);max-width:60ch}
.hero-split .wrap{display:grid;grid-template-columns:1.1fr .9fr;gap:40px;align-items:center}.art{border-radius:var(--radius);overflow:hidden;aspect-ratio:4/3;border:1px solid var(--border)}
.hero-centered{text-align:center}.hero-centered .lead{margin:0 auto 24px}.hero-banner{position:relative;color:#fff;padding:0}.hero-banner .art{position:absolute;inset:0;border-radius:0;aspect-ratio:auto;border:0}
.hero-banner .inner{position:relative;padding:calc(var(--pad)*1.4) 0;background:linear-gradient(90deg,rgba(0,0,0,.72),rgba(0,0,0,.35))}.hero-banner .lead{color:#f0f0f0}.hero-minimal{padding-bottom:16px}
.grid{display:grid;gap:20px;grid-template-columns:repeat(auto-fill,minmax(240px,1fr))}.card{background:var(--surface);border:1px solid var(--border);border-radius:var(--radius);padding:20px;display:flex;flex-direction:column;gap:8px}
section.alt .card{background:var(--bg)}.price{font-weight:700;color:var(--primary)}.list-row{display:flex;justify-content:space-between;gap:16px;padding:14px 0;border-bottom:1px solid var(--border)}
table{width:100%;border-collapse:collapse}td,th{padding:10px;border-bottom:1px solid var(--border);text-align:left}.badge{display:inline-block;align-self:flex-start;flex:none;width:auto;max-width:max-content;font-size:.8rem;padding:2px 8px;border-radius:99px;background:var(--accent);color:${mix(doc.theme.colors.accent, '#000000', 0.85)}}
details{border-bottom:1px solid var(--border);padding:12px 0}summary{cursor:pointer;font-weight:600;min-height:32px}.num{font-family:var(--fh);font-size:2rem;color:var(--primary);align-self:flex-start}
.prow{align-items:center}.prow h3{margin:0 0 4px}.prow .muted{margin:0}.prow-buy{display:flex;align-items:center;gap:12px;flex:none}.prow-buy .price{margin:0}
.split{display:grid;grid-template-columns:1fr 1fr;gap:40px;align-items:center}.cta-band{background:var(--primary);color:var(--on-primary)}.cta-band .btn{background:var(--on-primary);color:var(--primary)}
.mosaic{display:grid;grid-template-columns:2fr 1fr;grid-auto-rows:180px;gap:12px}.mosaic .art{aspect-ratio:auto;height:100%}.mosaic .art:first-child{grid-row:span 2}
form.f{display:grid;gap:12px;max-width:560px}label{font-weight:600;display:grid;gap:4px}input,textarea,select{font:inherit;padding:10px 12px;border:1px solid var(--border);border-radius:var(--radius);background:var(--surface);color:var(--text);min-height:44px}
.check{display:flex;gap:8px;align-items:flex-start;font-weight:400}.check input{min-height:auto;margin-top:6px}footer{border-top:1px solid var(--border);padding:32px 0;color:var(--muted);font-size:.95rem}
.preview-bar{background:#c98a00;color:#000;text-align:center;padding:6px;font-weight:600;font-size:.9rem}.cart-btn{position:relative}.cart-count{background:var(--accent);border-radius:99px;padding:0 7px;font-size:.8rem}
.mm-widget{position:fixed;right:16px;bottom:16px;z-index:50;display:flex;flex-direction:column;align-items:flex-end;gap:8px}.mm-panel{width:min(360px,calc(100vw - 32px));max-height:60vh;display:none;flex-direction:column;background:var(--surface);border:1px solid var(--border);border-radius:12px;box-shadow:0 8px 30px rgba(0,0,0,.2)}
.mm-panel.open{display:flex}.mm-log{overflow:auto;padding:12px;display:flex;flex-direction:column;gap:8px;min-height:160px}.mm-msg{padding:8px 12px;border-radius:12px;max-width:85%}.mm-msg.me{align-self:flex-end;background:var(--primary);color:var(--on-primary)}.mm-msg.ai{background:var(--bg);border:1px solid var(--border)}
.mm-panel form{display:flex;gap:6px;padding:8px;border-top:1px solid var(--border)}.mm-panel input{flex:1}.mm-note{font-size:.75rem;color:var(--muted);padding:0 12px 8px}
@media (max-width:760px){.prow{flex-direction:column;align-items:stretch}.prow-buy{justify-content:space-between}.hero-split .wrap,.split{grid-template-columns:1fr}.mosaic{grid-template-columns:1fr 1fr}nav.main ul{width:100%;overflow-x:auto;flex-wrap:nowrap}}
@media (prefers-reduced-motion:reduce){*{scroll-behavior:auto!important;transition:none!important}}`;
}

const art = (doc: SiteDoc, seed = 1) => `<div class="art">${artSvg(doc.theme.art, doc.theme.colors, seed)}</div>`;
function ctaHref(ctx: RenderCtx, doc: SiteDoc, target?: string) {
  if (target === 'call' && ctx.brain.phone) return `tel:${ctx.brain.phone.replace(/[^+0-9]/g, '')}`;
  const page = doc.pages.find((p) => (target === 'products' && p.id === 'shop') || (target === 'services' && p.id === 'services') || ((target === 'contact' || target === 'inquiry') && p.id === 'contact'));
  return page ? pageHref(ctx, page) : pageHref(ctx, '');
}
function cartButton(p: RenderProduct, doc: SiteDoc) {
  if (!doc.features.cart) return '';
  const out = p.kind === 'physical' && p.available !== null && p.available <= 0;
  return `<button class="btn" type="button" data-add="${e(p.id)}" data-name="${e(p.name)}" data-price="${p.price_minor}" data-cur="${e(p.currency)}" ${out ? 'disabled aria-disabled="true"' : ''}>${out ? 'Nema na stanju' : 'Dodaj u korpu'}</button>`;
}
function productImage(p: RenderProduct, ctx: RenderCtx, doc: SiteDoc) {
  return p.image_media_id && ctx.mode !== 'proposal' && ctx.apiBase ? `<img src="${e(ctx.apiBase)}/media/${e(p.image_media_id)}" alt="${e(p.name)}" loading="lazy" style="aspect-ratio:4/3;object-fit:cover;border-radius:var(--radius)">` : art(doc, p.name.length * 31);
}
const digitalBadge = (p: RenderProduct) => (p.kind === 'digital' ? '<span class="badge">Digitalno</span>' : '');
const price = (p: RenderProduct) => `<p class="price">${e(formatMoney(p.price_minor, p.currency))}</p>`;
/** Card (grid/featured layouts). */
function productCard(p: RenderProduct, ctx: RenderCtx, doc: SiteDoc) {
  return `<article class="card" data-product="${e(p.id)}">${productImage(p, ctx, doc)}<h3>${e(p.name)}</h3>${digitalBadge(p)}<p class="muted">${e(p.description.slice(0, 140))}</p>
${price(p)}${cartButton(p, doc)}</article>`;
}
/** Row (list layout): every product exactly once, with the same data and cart button as a card. */
function productRow(p: RenderProduct, doc: SiteDoc) {
  return `<article class="list-row prow" data-product="${e(p.id)}"><div><h3>${e(p.name)}</h3>${digitalBadge(p)}<p class="muted">${e(p.description.slice(0, 140))}</p></div><div class="prow-buy">${price(p)}${cartButton(p, doc)}</div></article>`;
}

export function renderSection(s: Section, doc: SiteDoc, ctx: RenderCtx, idx: number) {
  const p = s.props; const alt = idx % 2 === 1 ? ' alt' : '';
  const H = (tag = 'h2') => p.heading ? `<${tag}>${e(p.heading)}</${tag}>` : '';
  const b = ctx.brain;
  switch (s.type) {
    case 'hero': {
      const btn = p.ctaLabel ? `<p><a class="btn" href="${ctaHref(ctx, doc, p.ctaTarget)}">${e(p.ctaLabel)}</a></p>` : '';
      const head = `<h1>${e(p.heading ?? doc.meta.businessName)}</h1>${p.subheading ? `<p class="lead">${e(p.subheading)}</p>` : ''}${btn}`;
      if (s.variant === 'split') return `<section class="hero-split" id="${s.id}"><div class="wrap"><div>${head}</div>${art(doc, p.artSeed)}</div></section>`;
      if (s.variant === 'banner') return `<section class="hero-banner" id="${s.id}">${art(doc, p.artSeed)}<div class="inner"><div class="wrap">${head}</div></div></section>`;
      if (s.variant === 'centered') return `<section class="hero-centered" id="${s.id}"><div class="wrap">${head}</div></section>`;
      return `<section class="hero-minimal" id="${s.id}"><div class="wrap">${head}</div></section>`;
    }
    case 'services': {
      const items = p.items ?? [];
      const price = (i: any) => typeof i.priceMinor === 'number' ? `<span class="price">${e(formatMoney(i.priceMinor, i.currency ?? 'RSD'))}</span>` : '<span class="muted">cena na upit</span>';
      const body = s.variant === 'cards' ? `<div class="grid">${items.map((i) => `<div class="card"><h3>${e(i.title)}</h3>${i.text ? `<p class="muted">${e(i.text)}</p>` : ''}${price(i)}</div>`).join('')}</div>`
        : s.variant === 'table' ? `<table><caption class="skip">${e(p.heading ?? 'Usluge')}</caption><thead><tr><th scope="col">Usluga</th><th scope="col">Cena</th></tr></thead><tbody>${items.map((i) => `<tr><td>${e(i.title)}${i.text ? `<br><small class="muted">${e(i.text)}</small>` : ''}</td><td>${price(i)}</td></tr>`).join('')}</tbody></table>`
        : items.map((i) => `<div class="list-row"><div><strong>${e(i.title)}</strong>${i.text ? `<div class="muted">${e(i.text)}</div>` : ''}</div>${price(i)}</div>`).join('');
      return `<section class="${alt}" id="${s.id}"><div class="wrap">${H()}${body}</div></section>`;
    }
    case 'products': {
      const list = ctx.products.filter((x) => !p.categoryId || x.category_id === p.categoryId).slice(0, p.limit ?? 8);
      const body = list.length ? (s.variant === 'list' ? `<div class="plist">${list.map((x) => productRow(x, doc)).join('')}</div>`
        : `<div class="grid">${list.map((x) => productCard(x, ctx, doc)).join('')}</div>`) : '<p class="muted">Proizvodi će uskoro biti dostupni.</p>';
      const more = doc.pages.find((pg) => pg.id === 'shop');
      return `<section class="${alt}" id="${s.id}"><div class="wrap">${H()}${body}${more && (p.limit ?? 8) < 48 ? `<p style="margin-top:20px"><a class="btn ghost" href="${pageHref(ctx, more)}">Sva ponuda</a></p>` : ''}</div></section>`;
    }
    case 'about': return s.variant === 'split'
      ? `<section class="${alt}" id="${s.id}"><div class="wrap split"><div>${H()}<p>${e(p.body ?? '')}</p></div>${art(doc, p.artSeed)}</div></section>`
      : `<section class="${alt}" id="${s.id}"><div class="wrap">${H()}<p class="lead">${e(p.body ?? '')}</p></div></section>`;
    case 'values': return `<section class="${alt}" id="${s.id}"><div class="wrap">${H()}<div class="grid">${(p.items ?? []).map((i, n) => `<div class="card">${s.variant === 'numbered' ? `<span class="num" aria-hidden="true">0${n + 1}</span>` : '<span class="badge" aria-hidden="true">✓</span>'}<h3>${e(i.title)}</h3>${i.text ? `<p class="muted">${e(i.text)}</p>` : ''}</div>`).join('')}</div></div></section>`;
    case 'hours': {
      const rows = b.hours.map((h: any) => `<tr><th scope="row">${DAY_SR[h.day]}</th><td>${h.closed ? 'Zatvoreno' : `${e(h.open)}–${e(h.close)}`}</td></tr>`).join('');
      return `<section class="${alt}" id="${s.id}"><div class="wrap">${H()}${rows ? `<table style="max-width:480px">${rows}</table>` : '<p class="muted">Radno vreme nije uneto.</p>'}</div></section>`;
    }
    case 'contact': {
      const lines = [b.address && `<p><strong>Adresa:</strong> ${e(b.address.text)}${b.address.city ? `, ${e(b.address.city)}` : ''}</p>`, b.phone && `<p><strong>Telefon:</strong> <a href="tel:${e(b.phone.replace(/[^+0-9]/g, ''))}">${e(b.phone)}</a></p>`, b.email && `<p><strong>Email:</strong> <a href="mailto:${e(b.email)}">${e(b.email)}</a></p>`].filter(Boolean).join('');
      const card = `<div class="card">${lines || '<p class="muted">Kontakt podaci još nisu uneti.</p>'}</div>`;
      return s.variant === 'split' ? `<section class="${alt}" id="${s.id}"><div class="wrap split"><div>${H()}${p.subheading ? `<p class="lead">${e(p.subheading)}</p>` : ''}</div>${card}</div></section>`
        : `<section class="${alt}" id="${s.id}"><div class="wrap">${H()}${p.subheading ? `<p class="muted">${e(p.subheading)}</p>` : ''}${card}</div></section>`;
    }
    case 'faq': return `<section class="${alt}" id="${s.id}"><div class="wrap">${H()}${(p.items ?? []).map((i) => s.variant === 'accordion' ? `<details><summary>${e(i.title)}</summary><p>${e(i.text ?? '')}</p></details>` : `<h3>${e(i.title)}</h3><p>${e(i.text ?? '')}</p>`).join('')}</div></section>`;
    case 'cta': return s.variant === 'band'
      ? `<section class="cta-band" id="${s.id}"><div class="wrap" style="display:flex;flex-wrap:wrap;gap:16px;align-items:center;justify-content:space-between">${H()}<a class="btn" href="${ctaHref(ctx, doc, p.ctaTarget)}">${e(p.ctaLabel ?? 'Kontakt')}</a></div></section>`
      : `<section class="${alt}" id="${s.id}"><div class="wrap"><div class="card" style="text-align:center;align-items:center">${H()}<a class="btn" href="${ctaHref(ctx, doc, p.ctaTarget)}">${e(p.ctaLabel ?? 'Kontakt')}</a></div></div></section>`;
    case 'gallery': return `<section class="${alt}" id="${s.id}"><div class="wrap">${H()}<div class="${s.variant === 'mosaic' ? 'mosaic' : 'grid'}">${[0, 1, 2].map((k) => art(doc, (p.artSeed ?? 1) + k * 97)).join('')}</div><p class="muted" style="font-size:.85rem">Dekorativne ilustracije — zamenite ih svojim fotografijama u biblioteci medija.</p></div></section>`;
    case 'policies': {
      const pol = b.policies;
      return `<section class="${alt}" id="${s.id}"><div class="wrap">${H()}${pol.length ? pol.map((x: any) => `<h3>${e(x.title ?? x.key)}</h3><p>${e(x.text ?? '')}</p>`).join('') : '<p class="muted">Uslovi kupovine još nisu uneti.</p>'}
<h3>Plaćanje</h3><p>Plaćanje karticom ide preko platnog provajdera — mi ne vidimo niti čuvamo podatke vaše kartice. Moguće je i plaćanje pouzećem za fizičke proizvode.</p>
<h3>Privatnost</h3><p>Vaše podatke koristimo samo za obradu narudžbine i odgovor na upit. Promotivne poruke šaljemo samo uz vašu izričitu saglasnost; odjava je moguća u svakom trenutku porukom „STOP”.</p></div></section>`;
    }
    case 'inquiry': return `<section class="${alt}" id="${s.id}"><div class="wrap">${H()}${p.subheading ? `<p class="muted">${e(p.subheading)}</p>` : ''}
<form class="f" data-inquiry ${ctx.mode === 'proposal' ? 'onsubmit="return false"' : ''}><label>Ime<input name="name" required maxlength="160" autocomplete="name"></label><label>Email ili telefon<input name="contact" required maxlength="254" autocomplete="email"></label>
<label>Poruka<textarea name="message" required maxlength="2000" rows="4"></textarea></label><label class="check"><input type="checkbox" name="consentMarketing"> Želim da primam obaveštenja o ponudama (opciono, odjava u svakom trenutku).</label>
<button class="btn" type="submit">Pošalji</button><p role="status" aria-live="polite" data-status></p></form></div></section>`;
  }
}

function jsonLd(doc: SiteDoc, ctx: RenderCtx) {
  const b = ctx.brain;
  const o: Record<string, unknown> = { '@context': 'https://schema.org', '@type': doc.siteType === 'service' ? 'LocalBusiness' : 'Store', name: doc.meta.businessName, description: doc.meta.description };
  if (b.address) o.address = { '@type': 'PostalAddress', streetAddress: b.address.text, addressLocality: b.address.city, addressCountry: 'RS' };
  if (b.phone) o.telephone = b.phone;
  if (b.email) o.email = b.email;
  if (b.hours.length) o.openingHoursSpecification = b.hours.filter((h: any) => !h.closed).map((h: any) => ({ '@type': 'OpeningHoursSpecification', dayOfWeek: ({ mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' } as any)[h.day], opens: h.open, closes: h.close }));
  if (ctx.origin) o.url = ctx.origin + ctx.base;
  return JSON.stringify(o).replace(/</g, '\\u003c');
}

export function renderPage(doc: SiteDoc, pageSlug: string, ctx: RenderCtx, extraMain?: string): string | null {
  const page = doc.pages.find((p) => p.slug === pageSlug);
  if (!page && extraMain === undefined) return null;
  const title = page && page.id !== 'home' ? `${page.title} | ${doc.meta.businessName}` : doc.meta.title;
  const nav = doc.pages.filter((p) => p.id !== 'terms').map((p) => `<li><a href="${pageHref(ctx, p)}"${p === page ? ' aria-current="page"' : ''}>${e(p.navLabel)}</a></li>`).join('');
  const main = extraMain ?? page!.sections.map((s, i) => renderSection(s, doc, ctx, i)).join('\n');
  const terms = doc.pages.find((p) => p.id === 'terms');
  const banner = ctx.mode === 'preview' ? `<div class="preview-bar" role="note">NACRT ${e(ctx.versionLabel ?? '')} — pregled, nije objavljeno</div>` : ctx.mode === 'proposal' ? (ctx.versionLabel ? `<div class="preview-bar" role="note">NACRT ${e(ctx.versionLabel)} — pregled u uređivaču, nije objavljeno</div>` : '<div class="preview-bar" role="note">PREDLOG DIZAJNA — primer</div>') : '';
  const widgets = ctx.mode === 'proposal' ? '' : `<div class="mm-widget">
${ctx.chatEnabled ? `<div class="mm-panel" id="mm-chat" role="dialog" aria-label="Chat"><div class="mm-log" aria-live="polite"></div><p class="mm-note">Odgovara automatski asistent na osnovu proverenih podataka biznisa. Nije jezički model.</p><form><label class="skip" for="mm-in">Poruka</label><input id="mm-in" maxlength="1000" autocomplete="off" placeholder="Napišite pitanje…"><button class="btn" type="submit">Pošalji</button></form></div>` : ''}
<div style="display:flex;gap:8px">${ctx.voiceEnabled && doc.features.voice ? '<button class="btn ghost" type="button" data-voice aria-pressed="false">🎙 Glasovni asistent</button>' : ''}${ctx.chatEnabled ? '<button class="btn" type="button" data-chat-toggle aria-expanded="false" aria-controls="mm-chat">💬 Chat</button>' : ''}</div></div>`;
  const cart = doc.features.cart && ctx.mode !== 'proposal' ? `<a class="btn ghost cart-btn" href="${pageHref(ctx, 'korpa')}">Korpa <span class="cart-count" data-cart-count>0</span></a>` : '';
  const canonical = ctx.origin && ctx.mode === 'published' ? `<link rel="canonical" href="${e(ctx.origin + ctx.base + (page?.slug ?? pageSlug))}">` : '';
  return `<!doctype html><html lang="${doc.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${e(title)}</title><meta name="description" content="${e(doc.meta.description)}">${canonical}
<meta property="og:title" content="${e(title)}"><meta property="og:description" content="${e(doc.meta.description)}"><meta property="og:type" content="website"><meta name="theme-color" content="${doc.theme.colors.primary}">
${ctx.mode !== 'published' ? '<meta name="robots" content="noindex,nofollow">' : ''}<script type="application/ld+json">${jsonLd(doc, ctx)}</script><style>${css(doc)}</style></head>
<body data-mm-api="${e(ctx.apiBase ?? '')}" data-mm-slug="${e(ctx.slug ?? '')}" data-mm-base="${e(ctx.base)}" data-mm-mode="${ctx.mode}">${banner}<a class="skip" href="#main">Preskoči na sadržaj</a>
<header class="site"><div class="wrap"><a class="brand" href="${pageHref(ctx, '')}">${e(doc.meta.businessName)}</a><nav class="main" aria-label="Glavna navigacija"><ul>${nav}</ul></nav>${cart}</div></header>
<main id="main">${main}</main>
<footer><div class="wrap"><p><strong>${e(doc.meta.businessName)}</strong>${ctx.brain.address ? ` · ${e(ctx.brain.address.text)}` : ''}${ctx.brain.phone ? ` · ${e(ctx.brain.phone)}` : ''}</p>
<p>${terms ? `<a href="${pageHref(ctx, terms)}">Uslovi kupovine i privatnost</a> · ` : ''}© ${new Date().getFullYear()} · Lokalno generisan sajt (Moj Menadžer MVP)</p></div></footer>
${widgets}${ctx.mode !== 'proposal' ? `<script src="/_mm/site.js" defer></script>` : ''}</body></html>`;
}

export function renderCheckoutMain(doc: SiteDoc) {
  return `<section><div class="wrap"><h1>Korpa i naručivanje</h1><div data-cart-lines><p class="muted">Korpa je prazna.</p></div>
<form class="f" data-checkout hidden><h2>Podaci za narudžbinu</h2><label>Ime i prezime<input name="name" required minlength="2" maxlength="160" autocomplete="name"></label>
<label>Email<input name="email" type="email" required maxlength="254" autocomplete="email"></label><label>Telefon (opciono)<input name="phone" maxlength="25" autocomplete="tel"></label>
<fieldset data-shipping hidden style="border:1px solid var(--border);border-radius:var(--radius);padding:12px"><legend>Dostava</legend><div data-rates></div>
<div data-address><label>Ulica i broj<input name="street" maxlength="200" autocomplete="street-address"></label><label>Grad<input name="city" maxlength="80" autocomplete="address-level2"></label><label>Poštanski broj<input name="postalCode" pattern="\\d{5}" maxlength="5" autocomplete="postal-code"></label></div></fieldset>
<fieldset style="border:1px solid var(--border);border-radius:var(--radius);padding:12px"><legend>Plaćanje</legend><label class="check"><input type="radio" name="paymentMethod" value="card_sim" checked> Kartica (preko platnog provajdera — <strong>simulacija</strong>)</label><label class="check" data-cod><input type="radio" name="paymentMethod" value="cod"> Pouzećem</label></fieldset>
<div data-totals></div><label class="check"><input type="checkbox" name="acceptTerms" required> Prihvatam uslove kupovine.</label><label class="check"><input type="checkbox" name="consentMarketing"> Želim obaveštenja o ponudama (opciono).</label>
<button class="btn" type="submit">Naruči</button><p role="status" aria-live="polite" data-status></p></form></div></section>`;
}
