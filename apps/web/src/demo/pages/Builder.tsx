import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useToast, Pill } from '../../ui';
import { EmptyState, Field, Head, Icon, Modal, useConfirm } from '../components';
import { updateBiz, useBiz } from '../store';
import { DIRECTIONS, TOKENS, apply, command, proposals, quality, renderHtml, sameDoc, setColors, setDirection, type Section, type SiteDoc } from '../site';
import { SECTION_SR, VARIANTS, SECTION_TYPES } from '@server/modules/sites/schema';
import type { BizData } from '../types';
import { ago, money, nowIso, parsePrice, uid, when } from '../util';

type Device = 'desktop' | 'tablet' | 'phone';
// +2px for the 1px frame border, so the site inside sees exactly 820 / 390 CSS pixels.
const WIDTH: Record<Device, string> = { desktop: '100%', tablet: '822px', phone: '392px' };
const DATA_SECTIONS: Partial<Record<Section['type'], { text: string; to: string; link: string }>> = {
  services: { text: 'Stavke se čitaju iz kataloga (aktivne usluge).', to: '/katalog', link: 'Katalog' },
  products: { text: 'Proizvodi se čitaju iz kataloga (aktivni proizvodi).', to: '/katalog', link: 'Katalog' },
  hours: { text: 'Radno vreme se čita iz poslovnog profila.', to: '/profil', link: 'Profil' },
  contact: { text: 'Adresa, telefon i email se čitaju iz poslovnog profila.', to: '/profil', link: 'Profil' },
  faq: { text: 'Pitanja i pravila se čitaju iz Business Brain-a.', to: '/brain', link: 'Business Brain' },
  values: { text: 'Ako u Business Brain-u postoje „Priča i vrednosti", prikazuju se one.', to: '/brain', link: 'Business Brain' },
};
const ADDABLE = SECTION_TYPES.filter((t) => t !== 'policies' && t !== 'hero');

export function BuilderPage() {
  const b = useBiz();
  const [choose, setChoose] = useState(false);
  if (!b.site.versions.length || !b.site.draft) return <>
    <Head title="Website Builder" sub="Sajt se pravi iz poslovnog profila, kataloga i Business Brain-a. Izaberite jedan od predloga dizajna — posle ga menjate kako želite." />
    <Proposals b={b} onDone={() => undefined} />
  </>;
  return <><Editor b={b} onNewDesign={() => setChoose(true)} />{choose && <Modal wide title="Novi predlozi dizajna" onClose={() => setChoose(false)}><Proposals b={b} onDone={() => setChoose(false)} /></Modal>}</>;
}

function Frame({ html, title, onPage, className, width }: { html: string; title: string; onPage?: (slug: string) => void; className?: string; width?: string }) {
  const ref = useRef<HTMLIFrameElement>(null); const { push } = useToast();
  useEffect(() => {
    const f = (e: MessageEvent) => {
      if (e.source !== ref.current?.contentWindow || typeof e.data !== 'object' || !e.data) return;
      if (typeof e.data.mmPage === 'string') onPage?.(e.data.mmPage);
      else if (typeof e.data.mmBlocked === 'string') push('info', 'U demo pregledu spoljašnji linkovi (telefon, email, drugi sajtovi) su isključeni.');
    };
    window.addEventListener('message', f); return () => window.removeEventListener('message', f);
  }, [onPage, push]);
  return <iframe ref={ref} title={title} className={className} srcDoc={html} sandbox="allow-scripts" style={width ? { width } : undefined} />;
}

function Proposals({ b, onDone }: { b: BizData; onDone: () => void }) {
  const { push } = useToast();
  const list = useMemo(() => { try { return proposals(b); } catch { return []; } }, [b.id, b.profile, b.services, b.products, b.facts]);
  const [preview, setPreview] = useState<number | null>(null); const [page, setPage] = useState(''); const [device, setDevice] = useState<Device>('desktop');
  const pick = (i: number) => {
    const p = list[i]; const n = (b.site.versions.at(-1)?.n ?? 0) + 1;
    updateBiz((x) => { x.site.versions.push({ id: uid(), n, createdAt: nowIso(), note: `Izabran predlog: ${p.name}`, doc: p.doc }); x.site.draft = structuredClone(p.doc); x.site.base = n; }, `Website Builder: izabran dizajn „${p.name}" (v${n}).`);
    push('ok', `Sajt je napravljen (v${n}). Sada ga možete menjati.`); onDone();
  };
  if (!list.length) return <EmptyState icon="alert" title="Predlozi nisu mogli da se naprave" text="Proverite da profil ima naziv i pokušajte ponovo." />;
  return <>
    <div className="notice small" style={{ marginBottom: 14 }}>Predlozi su napravljeni iz vaših podataka: {b.profile.name}, {b.services.filter((s) => s.active).length} usluga, {b.products.filter((s) => s.active).length} proizvoda, {b.facts.filter((f) => f.category === 'faq').length} pitanja iz Business Brain-a. Dizajn i raspored biraju se po pravilima za vašu delatnost — nije korišćen AI model.</div>
    <div className="proposals">{list.map((p, i) => <div className="card prop" key={p.key} data-proposal={p.key}>
      <div className="thumb"><Frame html={renderHtml(p.doc, b, '', { proposal: true })} title={`Umanjeni prikaz: ${p.name}`} /></div>
      <div className="row"><h2 style={{ margin: 0 }}>{p.name}</h2>{p.recommended && <Pill s="ok">preporučeno</Pill>}</div>
      <p className="small muted" style={{ margin: 0 }}>{p.rationale}</p>
      <div className="swatches">{Object.entries(p.doc.theme.colors).slice(0, 6).map(([k, c]) => <span key={k} className="swatch" style={{ background: c }} title={k} />)}</div>
      <div className="row"><button className="btn sec" onClick={() => { setPreview(i); setPage(''); }}><Icon n="eye" />Pregledaj</button><button className="btn" onClick={() => pick(i)}><Icon n="check" />Izaberi ovaj dizajn</button></div>
    </div>)}</div>
    {preview !== null && <Modal wide title={`Predlog: ${list[preview].name}`} onClose={() => setPreview(null)} footer={<><button className="btn sec" onClick={() => setPreview(null)}>Zatvori</button><button className="btn" onClick={() => { const i = preview; setPreview(null); pick(i); }}>Izaberi ovaj dizajn</button></>}>
      <div className="previewbox">
        <div className="row"><PageTabs doc={list[preview].doc} page={page} setPage={setPage} /><DeviceSwitch device={device} setDevice={setDevice} /></div>
        <div className="pv"><Frame html={renderHtml(list[preview].doc, b, page, { label: 'predlog' })} title="Pregled predloga" onPage={setPage} width={WIDTH[device]} /></div>
      </div></Modal>}
  </>;
}

function PageTabs({ doc, page, setPage }: { doc: SiteDoc; page: string; setPage: (s: string) => void }) {
  return <div className="seg" role="group" aria-label="Stranice sajta">{doc.pages.map((p) => <button key={p.id} aria-pressed={page === p.slug} onClick={() => setPage(p.slug)}>{p.navLabel.replace(TOKENS.name, '')}</button>)}</div>;
}
function DeviceSwitch({ device, setDevice }: { device: Device; setDevice: (d: Device) => void }) {
  return <div className="seg right" role="group" aria-label="Veličina ekrana">{([['desktop', 'monitor', 'Računar'], ['tablet', 'tablet', 'Tablet'], ['phone', 'phone', 'Telefon']] as [Device, string, string][]).map(([k, i, l]) =>
    <button key={k} aria-pressed={device === k} onClick={() => setDevice(k)} aria-label={l} title={l}><Icon n={i} size={16} /> <span className="small">{l}</span></button>)}</div>;
}

type Tab = 'content' | 'design' | 'catalog' | 'command' | 'versions';
function Editor({ b, onNewDesign }: { b: BizData; onNewDesign: () => void }) {
  const { push } = useToast(); const confirm = useConfirm();
  const draft = b.site.draft!; const base = b.site.versions.find((v) => v.n === b.site.base) ?? b.site.versions.at(-1)!;
  const dirty = !sameDoc(draft, base.doc);
  const [tab, setTab] = useState<Tab>('content'); const [page, setPage] = useState(''); const [device, setDevice] = useState<Device>('desktop');
  const [viewing, setViewing] = useState<number | null>(null); const [saving, setSaving] = useState(false);
  const shown = viewing !== null ? b.site.versions.find((v) => v.n === viewing)?.doc ?? draft : draft;
  const pageObj = shown.pages.find((p) => p.slug === page) ?? shown.pages[0];
  const html = useMemo(() => renderHtml(shown, b, pageObj.slug, { label: viewing !== null ? `v${viewing} (samo pregled)` : dirty ? `zasnovan na v${base.n}, nesačuvane izmene` : `v${base.n}` }), [shown, b, pageObj.slug, viewing, dirty, base.n]);
  const q = useMemo(() => quality(draft, b), [draft, b]);
  const setDraft = (doc: SiteDoc, log?: string) => { updateBiz((x) => { x.site.draft = doc; }, log); setViewing(null); };
  const discard = async () => {
    if (!await confirm({ title: 'Odbaciti nesačuvane izmene?', danger: true, confirm: 'Odbaci', body: <p>Radna verzija se vraća na sačuvanu verziju v{base.n}.</p> })) return;
    setDraft(structuredClone(base.doc), `Website Builder: odbačene izmene (povratak na v${base.n}).`); push('ok', `Vraćeno na v${base.n}.`);
  };
  return <>
    <Head title="Website Builder" sub={<>Sajt za „{b.profile.name}" — gradi se iz profila, kataloga i Business Brain-a. Izmene se čuvaju automatski kao radna verzija; „Sačuvaj verziju" pravi trajnu verziju na koju se uvek možete vratiti.</>}
      actions={<><button className="btn sec" onClick={onNewDesign}><Icon n="layers" />Novi predlozi dizajna</button>{dirty && <button className="btn sec" onClick={discard}><Icon n="undo" />Odbaci izmene</button>}<button className="btn" onClick={() => setSaving(true)} disabled={!dirty}><Icon n="check" />Sačuvaj verziju</button></>} />
    <div className="row small" style={{ marginBottom: 12 }}>
      {dirty ? <Pill s="warn">nesačuvane izmene u odnosu na v{base.n}</Pill> : <Pill s="ok">sačuvano kao v{base.n}</Pill>}
      <span className="muted">{b.site.versions.length} {b.site.versions.length === 1 ? 'verzija' : 'verzija'} · kvalitet {q.score}/100</span>
      <span className="chip">objava na internet nije deo ove faze</span>
    </div>
    <div className="builder">
      <div className="card panel">
        <div className="tabs" role="tablist">{([['content', 'Sadržaj'], ['design', 'Dizajn'], ['catalog', 'Ponuda'], ['command', 'Komanda'], ['versions', `Verzije (${b.site.versions.length})`]] as [Tab, string][]).map(([k, l]) =>
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>
        {tab === 'content' && <ContentTab b={b} doc={draft} pageId={pageObj.id} setPage={(id) => setPage(draft.pages.find((p) => p.id === id)?.slug ?? '')} setDraft={setDraft} />}
        {tab === 'design' && <DesignTab b={b} doc={draft} setDraft={setDraft} />}
        {tab === 'catalog' && <CatalogTab b={b} />}
        {tab === 'command' && <CommandTab b={b} doc={draft} pageId={pageObj.id} setDraft={setDraft} />}
        {tab === 'versions' && <VersionsTab b={b} viewing={viewing} setViewing={setViewing} dirty={dirty} />}
      </div>
      <div className="stack">
        <div className="previewbox">
          <div className="row"><PageTabs doc={shown} page={pageObj.slug} setPage={setPage} /><DeviceSwitch device={device} setDevice={setDevice} /></div>
          {viewing !== null && <div className="notice warn small row">Prikazana je sačuvana verzija v{viewing}. Radna verzija nije promenjena.<button className="btn sec sm right" onClick={() => setViewing(null)}>Nazad na radnu verziju</button></div>}
          <div className="pv"><Frame html={html} title="Pregled sajta" onPage={setPage} width={WIDTH[device]} /></div>
        </div>
        <div className="card">
          <div className="card-h"><h2><Icon n="shield" />Provera kvaliteta</h2><Pill s={q.score >= 90 ? 'ok' : q.score >= 70 ? 'warn' : 'err'}>{q.score}/100</Pill></div>
          {q.issues.length === 0 ? <p className="muted small" style={{ margin: 0 }}>Kontrast (WCAG AA), SEO naslov i opis, sadržaj i kontakt — sve je u redu.</p> :
            q.issues.map((i) => <div key={i.message} className="list-item small"><span className={`dot ${i.severity === 'error' ? 'err' : 'warn'}`} style={{ marginTop: 6 }} /><div className="body">{i.message}</div></div>)}
        </div>
      </div>
    </div>
    {saving && <SaveVersion b={b} onClose={() => setSaving(false)} />}
  </>;
}

function SaveVersion({ b, onClose }: { b: BizData; onClose: () => void }) {
  const { push } = useToast(); const [note, setNote] = useState('');
  const n = (b.site.versions.at(-1)?.n ?? 0) + 1;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    updateBiz((x) => { x.site.versions.push({ id: uid(), n, createdAt: nowIso(), note: note.trim() || 'Izmene u builderu', doc: structuredClone(x.site.draft!) }); x.site.base = n; }, `Website Builder: sačuvana verzija v${n}.`);
    push('ok', `Sačuvana je verzija v${n}.`); onClose();
  };
  return <Modal title={`Sačuvaj verziju v${n}`} onClose={onClose} footer={<><button className="btn sec" onClick={onClose}>Otkaži</button><button className="btn" type="submit" form="savev">Sačuvaj</button></>}>
    <form id="savev" className="form" onSubmit={submit}><Field label="Kratka beleška" hint="opciono — šta je promenjeno"><input value={note} onChange={(e) => setNote(e.target.value)} maxLength={120} placeholder="npr. Nova boja i tekst na početnoj" /></Field></form></Modal>;
}

const LINKS: { type: Section['type']; prop: 'heading' | 'subheading' | 'body'; token: string; label: string; from: (b: BizData) => string }[] = [
  { type: 'hero', prop: 'heading', token: TOKENS.tagline, label: 'slogan iz profila', from: (b) => b.profile.tagline || b.profile.name },
  { type: 'hero', prop: 'subheading', token: TOKENS.description, label: 'opis iz profila', from: (b) => b.profile.description },
  { type: 'about', prop: 'body', token: TOKENS.description, label: 'opis iz profila', from: (b) => b.profile.description },
];

function TextProp({ b, s, prop, label, multiline, onSet }: { b: BizData; s: Section; prop: 'heading' | 'subheading' | 'body' | 'ctaLabel'; label: string; multiline?: boolean; onSet: (v: string) => void }) {
  const v = (s.props[prop] as string | undefined) ?? '';
  const link = LINKS.find((l) => l.type === s.type && l.prop === prop);
  const linked = !!link && v === link.token;
  const max = prop === 'body' ? 3000 : prop === 'subheading' ? 300 : prop === 'ctaLabel' ? 40 : 120;
  const [local, setLocal] = useState(v);
  useEffect(() => setLocal(v), [v]);
  if (linked) return <div className="gap8"><span className="small"><strong>{label}</strong></span><div className="row small"><span className="chip link">povezano: {link!.label}</span><span className="muted" style={{ flex: '1 1 160px' }}>„{link!.from(b).slice(0, 80) || 'prazno'}"</span>
    <button className="btn sec sm" onClick={() => onSet(link!.from(b))}>Unesi poseban tekst</button></div></div>;
  const commit = () => { if (local !== v) onSet(local); };
  return <Field label={label}>{multiline ? <textarea rows={3} value={local} maxLength={max} onChange={(e) => setLocal(e.target.value)} onBlur={commit} /> : <input value={local} maxLength={max} onChange={(e) => setLocal(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); } }} />}
    {link && <button type="button" className="btn ghost sm" style={{ justifySelf: 'start' }} onClick={() => onSet(link.token)}>Poveži sa profilom ({link.label})</button>}</Field>;
}

function ContentTab({ b, doc, pageId, setPage, setDraft }: { b: BizData; doc: SiteDoc; pageId: string; setPage: (id: string) => void; setDraft: (d: SiteDoc, log?: string) => void }) {
  const { push } = useToast(); const confirm = useConfirm();
  const [open, setOpen] = useState<string | null>(null); const [add, setAdd] = useState<Section['type']>('cta');
  const page = doc.pages.find((p) => p.id === pageId) ?? doc.pages[0];
  const run = (ops: Parameters<typeof apply>[1], log: string) => { try { setDraft(apply(doc, ops), `Website Builder: ${log}`); } catch (e) { push('err', (e as Error).message); } };
  const meta = (field: 'title' | 'description', v: string) => run([{ op: 'setMeta', field, value: v.slice(0, field === 'title' ? 70 : 170) }], `SEO ${field === 'title' ? 'naslov' : 'opis'} izmenjen.`);
  return <div className="stack">
    <fieldset><legend>SEO (pretraživači)</legend>
      <Field label="Naslov stranice" hint={doc.meta.title.includes(TOKENS.name) ? '{{naziv}} se zamenjuje nazivom iz profila' : undefined}><input defaultValue={doc.meta.title} key={doc.meta.title} maxLength={70} onBlur={(e) => e.target.value !== doc.meta.title && meta('title', e.target.value)} /></Field>
      <Field label="Opis" hint={doc.meta.description.includes(TOKENS.description) ? '{{opis}} se zamenjuje opisom iz profila' : undefined}><textarea rows={2} defaultValue={doc.meta.description} key={doc.meta.description} maxLength={170} onBlur={(e) => e.target.value !== doc.meta.description && meta('description', e.target.value)} /></Field>
    </fieldset>
    <Field label="Stranica"><select value={page.id} onChange={(e) => { setPage(e.target.value); setOpen(null); }}>{doc.pages.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}</select></Field>
    <div className="gap8">{page.sections.map((s, i) => {
      const data = DATA_SECTIONS[s.type]; const isOpen = open === s.id;
      return <div key={s.id} className="gap8">
        <div className={`sec-row${isOpen ? ' open' : ''}`}>
          <button className="btn ghost sm" onClick={() => setOpen(isOpen ? null : s.id)} aria-expanded={isOpen} style={{ flex: 1, justifyContent: 'flex-start', minWidth: 0 }}>
            <span className="t"><strong>{SECTION_SR[s.type]}</strong>{s.props.heading && <span className="muted"> · {s.props.heading.replace(TOKENS.tagline, 'slogan').slice(0, 34)}</span>}</span></button>
          <button className="iconbtn" disabled={i === 0 || (i === 1 && page.sections[0].type === 'hero')} onClick={() => run([{ op: 'moveSection', sectionId: s.id, delta: -1 }], `pomerena sekcija „${SECTION_SR[s.type]}".`)} aria-label={`Pomeri gore: ${SECTION_SR[s.type]}`}><Icon n="up" size={15} /></button>
          <button className="iconbtn" disabled={i === page.sections.length - 1 || (i === 0 && s.type === 'hero')} onClick={() => run([{ op: 'moveSection', sectionId: s.id, delta: 1 }], `pomerena sekcija „${SECTION_SR[s.type]}".`)} aria-label={`Pomeri dole: ${SECTION_SR[s.type]}`}><Icon n="down" size={15} /></button>
          <button className="iconbtn" disabled={page.id === 'home' && i === 0 && s.type === 'hero'} onClick={async () => { if (await confirm({ title: 'Ukloniti sekciju?', danger: true, confirm: 'Ukloni', body: <p>Sekcija „{SECTION_SR[s.type]}" biće uklonjena sa stranice „{page.title}". Možete je vratiti dugmetom „Odbaci izmene" ili iz verzija.</p> })) run([{ op: 'removeSection', sectionId: s.id }], `uklonjena sekcija „${SECTION_SR[s.type]}".`); }} aria-label={`Ukloni: ${SECTION_SR[s.type]}`}><Icon n="trash" size={15} /></button>
        </div>
        {isOpen && <div className="card flat gap8" style={{ padding: 12 }}>
          {data && <div className="notice small">{data.text} <Link to={data.to}>{data.link}</Link></div>}
          {s.type !== 'gallery' && <TextProp b={b} s={s} prop="heading" label="Naslov" onSet={(v) => run([{ op: 'setSectionProp', sectionId: s.id, prop: 'heading', value: v }], `naslov sekcije „${SECTION_SR[s.type]}" izmenjen.`)} />}
          {(s.type === 'hero' || s.type === 'contact' || s.type === 'inquiry') && <TextProp b={b} s={s} prop="subheading" label="Podnaslov" multiline onSet={(v) => run([{ op: 'setSectionProp', sectionId: s.id, prop: 'subheading', value: v }], 'podnaslov izmenjen.')} />}
          {s.type === 'about' && <TextProp b={b} s={s} prop="body" label="Tekst" multiline onSet={(v) => run([{ op: 'setSectionProp', sectionId: s.id, prop: 'body', value: v }], 'tekst „O nama" izmenjen.')} />}
          {(s.type === 'hero' || s.type === 'cta') && <TextProp b={b} s={s} prop="ctaLabel" label="Tekst dugmeta" onSet={(v) => run([{ op: 'setSectionProp', sectionId: s.id, prop: 'ctaLabel', value: v }], 'tekst dugmeta izmenjen.')} />}
          {VARIANTS[s.type].length > 1 && <Field label="Raspored"><select value={s.variant} onChange={(e) => run([{ op: 'setVariant', sectionId: s.id, variant: e.target.value }], `raspored sekcije „${SECTION_SR[s.type]}" → ${e.target.value}.`)}>{VARIANTS[s.type].map((v) => <option key={v} value={v}>{v}</option>)}</select></Field>}
          {s.type === 'inquiry' && <p className="small muted" style={{ margin: 0 }}>Forma za upit se prikazuje, ali u demo verziji ništa ne šalje.</p>}
        </div>}
      </div>;
    })}</div>
    <div className="row" style={{ alignItems: 'flex-end' }}><Field label="Dodaj sekciju"><select value={add} onChange={(e) => setAdd(e.target.value as Section['type'])}>{ADDABLE.map((t) => <option key={t} value={t}>{SECTION_SR[t]}</option>)}</select></Field>
      <button className="btn sec" onClick={() => run([{ op: 'addSection', pageId: page.id, type: add }], `dodata sekcija „${SECTION_SR[add]}" na stranicu „${page.title}".`)}><Icon n="plus" />Dodaj</button></div>
  </div>;
}

function DesignTab({ b, doc, setDraft }: { b: BizData; doc: SiteDoc; setDraft: (d: SiteDoc, log?: string) => void }) {
  const { push } = useToast(); const t = doc.theme; const c = t.colors;
  const safe = (fn: () => SiteDoc, log: string) => { try { setDraft(fn(), `Website Builder: ${log}`); } catch (e) { push('err', (e as Error).message); } };
  const color = (k: 'primary' | 'accent' | 'bg', v: string) => safe(() => setColors(doc, { [k]: v.toLowerCase() } as any), `boja (${k}) → ${v}.`);
  return <div className="stack">
    <div className="gap8"><strong className="small">Dizajnerski pravac</strong>
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(150px,1fr))', gap: 8 }}>{DIRECTIONS.map((d) => <button key={d.key} className="dir" aria-pressed={t.direction === d.key} onClick={() => safe(() => setDirection(doc, d.key, b.profile.brandColor), `dizajnerski pravac → ${d.sr}.`)}>
        <span className="swatches">{[d.base.bg, d.base.primary, d.base.accent].map((x) => <span key={x} className="swatch" style={{ background: x, width: 18, height: 18 }} />)}</span><strong className="small">{d.sr}</strong></button>)}</div></div>
    <div className="cols" style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(3,minmax(0,1fr))' }}>
      {([['primary', 'Glavna'], ['accent', 'Akcenat'], ['bg', 'Pozadina']] as ['primary' | 'accent' | 'bg', string][]).map(([k, l]) => <Field key={k} label={l}><input type="color" value={c[k]} onChange={(e) => color(k, e.target.value)} aria-label={`Boja: ${l}`} style={{ width: '100%', padding: 2 }} /></Field>)}
    </div>
    <button className="btn sec sm" style={{ justifySelf: 'start' }} onClick={() => color('primary', b.profile.brandColor)}>Primeni boju brenda iz profila ({b.profile.brandColor})</button>
    <p className="small muted" style={{ margin: 0 }}>Kontrast se automatski koriguje da tekst ostane čitljiv (WCAG AA).</p>
    <div className="cols" style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(2,minmax(0,1fr))' }}>
      <Field label="Font naslova"><select value={t.fonts.heading} onChange={(e) => safe(() => setColors(doc, {}, { fonts: { ...t.fonts, heading: e.target.value as any } }), `font naslova → ${e.target.value}.`)}>{['serif', 'sans', 'rounded', 'mono', 'slab'].map((x) => <option key={x}>{x}</option>)}</select></Field>
      <Field label="Font teksta"><select value={t.fonts.body} onChange={(e) => safe(() => setColors(doc, {}, { fonts: { ...t.fonts, body: e.target.value as any } }), `font teksta → ${e.target.value}.`)}>{['serif', 'sans', 'rounded'].map((x) => <option key={x}>{x}</option>)}</select></Field>
      <Field label={`Zaobljenost (${t.radius}px)`}><input type="range" min={0} max={28} value={t.radius} onChange={(e) => safe(() => setColors(doc, {}, { radius: Number(e.target.value) }), `zaobljenost → ${e.target.value}px.`)} /></Field>
      <Field label={`Veličina teksta (${Math.round(t.scale * 100)}%)`}><input type="range" min={85} max={130} step={5} value={Math.round(t.scale * 100)} onChange={(e) => safe(() => setColors(doc, {}, { scale: Number(e.target.value) / 100 }), `veličina teksta → ${e.target.value}%.`)} /></Field>
      <Field label="Razmak sekcija"><select value={t.density} onChange={(e) => safe(() => setColors(doc, {}, { density: e.target.value as any }), `razmak → ${e.target.value}.`)}><option value="compact">Zbijeno</option><option value="normal">Normalno</option><option value="airy">Prozračno</option></select></Field>
    </div>
  </div>;
}

function CatalogTab({ b }: { b: BizData }) {
  const { push } = useToast();
  const [name, setName] = useState(''); const [price, setPrice] = useState(''); const [err, setErr] = useState<string>();
  const isStore = b.profile.siteType !== 'service';
  const add = (e: FormEvent) => {
    e.preventDefault(); const p = parsePrice(price);
    if (name.trim().length < 2) { setErr('Naziv mora imati bar 2 znaka.'); return; }
    if (Number.isNaN(p) || (isStore && (p === null || p <= 0))) { setErr(isStore ? 'Unesite cenu veću od 0.' : 'Cena nije ispravna (prazno = na upit).'); return; }
    updateBiz((x) => { if (isStore) x.products.push({ id: uid(), name: name.trim(), description: '', priceMinor: p as number, category: '', kind: x.profile.siteType === 'digital_store' ? 'digital' : 'physical', stock: x.profile.siteType === 'digital_store' ? null : 10, active: true });
      else x.services.push({ id: uid(), name: name.trim(), description: '', priceMinor: p, durationMin: null, category: '', active: true }); }, `Website Builder: dodata ${isStore ? 'stavka u prodavnicu' : 'usluga'} „${name.trim()}".`);
    setName(''); setPrice(''); setErr(undefined); push('ok', 'Dodato u katalog i na sajt.');
  };
  const items = isStore ? b.products : b.services;
  const toggle = (id: string) => updateBiz((x) => { const l: { id: string; active: boolean }[] = isStore ? x.products : x.services; const it = l.find((s) => s.id === id)!; it.active = !it.active; });
  return <div className="stack">
    <p className="small muted" style={{ margin: 0 }}>{isStore ? 'Proizvodi' : 'Usluge'} na sajtu dolaze direktno iz kataloga. Isključena stavka se odmah sklanja sa sajta. Detaljno uređivanje (opis, kategorija, zalihe) je u <Link to="/katalog">katalogu</Link>.</p>
    {items.length === 0 ? <p className="muted">Katalog je prazan.</p> : items.map((x) => <div className="list-item" key={x.id}><div className="body"><div className="title">{x.name}</div><div className="small muted">{money(x.priceMinor)}</div></div>
      <label className="check small"><input type="checkbox" checked={x.active} onChange={() => toggle(x.id)} />na sajtu</label></div>)}
    <form className="form" onSubmit={add} noValidate><strong className="small">Brzo dodavanje</strong>
      <Field label="Naziv" error={err}><input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} /></Field>
      <Field label="Cena (RSD)" hint={isStore ? undefined : 'prazno = na upit'}><input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" /></Field>
      <button className="btn sec" type="submit"><Icon n="plus" />Dodaj {isStore ? 'proizvod' : 'uslugu'}</button></form>
  </div>;
}

const EXAMPLES = ['Promeni naslov u „Dobrodošli u naš salon"', 'Promeni glavnu boju u zelenu', 'Dodaj sekciju česta pitanja', 'Pomeri radno vreme gore', 'Zaobljeniji uglovi', 'Veća slova', 'Promeni stil u minimalističko'];
function CommandTab({ b, doc, pageId, setDraft }: { b: BizData; doc: SiteDoc; pageId: string; setDraft: (d: SiteDoc, log?: string) => void }) {
  const [text, setText] = useState(''); const [res, setRes] = useState<{ explanation: string[]; unrecognized: string[]; clarifications: string[]; safe: boolean; message: string } | null>(null); const { push } = useToast();
  const run = (e: FormEvent) => {
    e.preventDefault(); if (!text.trim()) return;
    try { const r = command(doc, text, pageId, { products: b.products.map((x) => ({ id: x.id, name: x.name })) }); setRes(r); if (r.ops.length) { setDraft(r.doc, `Website Builder (komanda): ${r.explanation.join(' ')}`); push('ok', 'Izmena je primenjena na radnu verziju.'); } else push('warn', 'Ništa nije promenjeno.'); }
    catch (x) { push('err', (x as Error).message); }
  };
  return <div className="stack">
    <p className="small muted" style={{ margin: 0 }}>Opišite izmenu na srpskom. Komande razume skup pravila (ne AI model): naslovi u navodnicima, boje, stil, fontovi, dodavanje, uklanjanje i pomeranje sekcija. Nepoznat zahtev se prijavljuje i ništa ne menja.</p>
    <form className="form" onSubmit={run}><textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder='npr. Promeni naslov u „Nova sezona" i promeni glavnu boju u plavu' aria-label="Komanda za izmenu sajta" maxLength={500} />
      <button className="btn" type="submit" disabled={!text.trim()}><Icon n="send" />Primeni</button></form>
    <div className="row" style={{ gap: 6 }}>{EXAMPLES.map((x) => <button key={x} className="chip link" style={{ cursor: 'pointer' }} onClick={() => setText(x)}>{x}</button>)}</div>
    {res && <div className="gap8 small">{res.safe && res.explanation.map((x) => <div key={x} className="notice ok">{x}</div>)}{!res.safe && <div className="notice warn" role="status">{res.message}</div>}</div>}
  </div>;
}

function VersionsTab({ b, viewing, setViewing, dirty }: { b: BizData; viewing: number | null; setViewing: (n: number | null) => void; dirty: boolean }) {
  const { push } = useToast(); const confirm = useConfirm();
  const rollback = async (n: number) => {
    if (!await confirm({ title: `Vratiti verziju v${n}?`, confirm: 'Vrati verziju', body: <><p>Napraviće se nova verzija sa sadržajem v{n}. Sve postojeće verzije ostaju sačuvane.</p>{dirty && <p className="notice warn small">Radna verzija ima nesačuvane izmene — biće zamenjene.</p>}</> })) return;
    const next = (b.site.versions.at(-1)?.n ?? 0) + 1;
    updateBiz((x) => { const src = x.site.versions.find((v) => v.n === n)!; x.site.versions.push({ id: uid(), n: next, createdAt: nowIso(), note: `Vraćeno na v${n}`, doc: structuredClone(src.doc) }); x.site.draft = structuredClone(src.doc); x.site.base = next; }, `Website Builder: vraćena verzija v${n} (nova v${next}).`);
    setViewing(null); push('ok', `Vraćena je verzija v${n} (sačuvano kao v${next}).`);
  };
  return <div className="versions">{[...b.site.versions].reverse().map((v) => <div key={v.id} className={`list-item${v.n === b.site.base ? ' cur' : ''}`} data-version={v.n}>
    <div className="body"><div className="title">v{v.n} {v.n === b.site.base && <Pill s="info">radna verzija zasnovana na ovoj</Pill>}</div><div className="small">{v.note}</div><div className="tiny muted" title={when(v.createdAt)}>{ago(v.createdAt)}</div></div>
    <div className="gap8"><button className="btn sec sm" onClick={() => setViewing(viewing === v.n ? null : v.n)} aria-pressed={viewing === v.n}><Icon n="eye" size={15} />{viewing === v.n ? 'Zatvori' : 'Pregledaj'}</button>
      <button className="btn sec sm" onClick={() => rollback(v.n)}><Icon n="undo" size={15} />Vrati</button></div>
  </div>)}</div>;
}
