import { useState, type FormEvent } from 'react';
import { api, dt } from '../api';
import { useBiz } from '../ctx';
import { useApi, useAction, Loading, Empty, Section, Pill } from '../ui';

const TYPES = { service: 'Uslužni biznis (salon, servis, restoran…)', physical_store: 'Prodavnica fizičkih proizvoda', digital_store: 'Prodavnica digitalnih proizvoda' } as const;
const WIDTHS = { Desktop: '100%', Tablet: '820px', Telefon: '390px' } as const;
const QUICK = ['promeni boju u zelenu', 'tamna tema', 'dodaj sekciju česta pitanja', 'pomeri radno vreme gore', 'zaobljeniji uglovi', 'veća slova', 'promeni raspored uvodne sekcije', 'uključi glasovni asistent'];

export function Website() {
  const { base } = useBiz();
  const sites = useApi<any[]>(`${base}/sites`);
  const [view, setView] = useState<'auto' | 'new'>('auto');
  const [siteId, setSiteId] = useState<string | null>(null);
  if (!sites.data) return <Loading />;
  const current = siteId ?? sites.data[0]?.id;
  if (view === 'new' || !sites.data.length) return <Proposals onCreated={(id) => { sites.reload(); setSiteId(id); setView('auto'); }} onCancel={sites.data.length ? () => setView('auto') : undefined} />;
  return <Section title="Website Builder" sub="Uređujte sajt razgovorom. Svaka izmena je nova verzija; objavljivanje je lokalna simulacija."
    actions={<>{sites.data.length > 1 && <select aria-label="Izaberi sajt" value={current} onChange={(e) => setSiteId(e.target.value)}>{sites.data.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>}
      <button className="btn sec" onClick={() => setView('new')}>Novi predlozi</button></>}>
    <Editor key={current} siteId={current} onChange={sites.reload} />
  </Section>;
}

function Proposals({ onCreated, onCancel }: { onCreated: (id: string) => void; onCancel?: () => void }) {
  const { base, biz } = useBiz();
  const [type, setType] = useState<keyof typeof TYPES>(biz.modes.includes('digital_products') ? 'digital_store' : biz.modes.includes('physical_retail') ? 'physical_store' : 'service');
  const [res, setRes] = useState<any>(null); const [pick, setPick] = useState<string | null>(null);
  const { run, busy } = useAction();
  const gen = () => run(async () => { const r = await api(`${base}/sites/proposals`, { body: { siteType: type } }); setRes(r); setPick(r.proposals.find((p: any) => p.recommended)?.id); return { status: 'succeeded', summary: `Napravljena ${r.proposals.length} predloga.` }; });
  const create = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const f = new FormData(e.currentTarget);
    run(() => api(`${base}/sites`, { body: { proposalId: pick, name: f.get('name') } }), undefined).then((o: any) => o?.result?.siteId && onCreated(o.result.siteId)); };
  return <Section title="Novi sajt" sub="Website Builder agent pravi više različitih predloga na osnovu potvrđenih podataka iz Business Brain-a." actions={onCancel && <button className="btn sec" onClick={onCancel}>Nazad</button>}>
    <div className="card row" style={{ alignItems: 'end' }}><label className="f">Vrsta sajta<select value={type} onChange={(e) => setType(e.target.value as any)}>{Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <button className="btn" onClick={gen} disabled={busy}>{busy ? 'Pravim…' : 'Napravi predloge'}</button></div>
    {res?.note && <p className="notice warn">{res.note}</p>}
    {res && <><div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(320px,1fr))', marginTop: 14 }}>{res.proposals.map((p: any) =>
      <div key={p.id} className="card" style={{ outline: pick === p.id ? '3px solid var(--primary)' : undefined }}>
        <div className="row" style={{ justifyContent: 'space-between' }}><h2>{p.directionSr}</h2>{p.recommended && <Pill s="succeeded">preporuka</Pill>}</div>
        <iframe className="preview" style={{ height: 420 }} title={`Predlog ${p.directionSr}`} src={`${base}/sites/proposals/${p.id}/render`} sandbox="" loading="lazy" />
        <p className="small">{p.rationale}</p><p className="small muted">Kvalitet: {p.quality.score}/100 · stranice: {p.pages.map((x: any) => x.title).join(', ')}</p>
        {p.quality.issues.length > 0 && <details><summary className="small">Napomene ({p.quality.issues.length})</summary><ul className="small">{p.quality.issues.map((i: any, k: number) => <li key={k}><Pill s={i.severity === 'error' ? 'failed' : 'warning'}>{i.severity}</Pill> {i.message}</li>)}</ul></details>}
        <button className="btn sec" onClick={() => setPick(p.id)} aria-pressed={pick === p.id}>{pick === p.id ? 'Izabrano ✓' : 'Izaberi'}</button></div>)}</div>
      <form className="card row" style={{ marginTop: 14, alignItems: 'end' }} onSubmit={create}><label className="f">Naziv sajta<input name="name" defaultValue={biz.name} required minLength={2} maxLength={120} /></label><button className="btn" disabled={!pick || busy}>Napravi nacrt od izabranog predloga</button></form></>}
  </Section>;
}

function Editor({ siteId, onChange }: { siteId: string; onChange: () => void }) {
  const { base } = useBiz();
  const s = useApi<any>(`${base}/sites/${siteId}`);
  const [page, setPage] = useState(''); const [width, setWidth] = useState<keyof typeof WIDTHS>('Desktop'); const [ver, setVer] = useState<string | null>(null);
  const [instr, setInstr] = useState(''); const [last, setLast] = useState<any>(null); const [tab, setTab] = useState('edit'); const [nonce, setNonce] = useState(0);
  const { run, busy } = useAction();
  if (!s.data) return <Loading />;
  const d = s.data; const doc = d.document;
  const reload = () => { s.reload(); onChange(); setNonce((n) => n + 1); setVer(null); };
  const edit = async (text: string) => { if (!text.trim()) return; const r = await run(() => api(`${base}/sites/${siteId}/edit`, { body: { instruction: text, pageId: doc.pages.find((p: any) => p.slug === page)?.id ?? 'home' } }).then((x: any) => { setLast(x); return x.outcome ?? { status: x.applied ? 'succeeded' : 'denied', summary: x.message }; }), reload); if (r) setInstr(''); };
  const errors = d.quality.issues.filter((i: any) => i.severity === 'error');
  return <>
    <div className="card row" style={{ justifyContent: 'space-between' }}>
      <div><strong>{d.name}</strong> · nacrt v{d.number} · {d.published_version_id ? <Pill s="succeeded">objavljeno (lokalno)</Pill> : <Pill s="pending">nije objavljeno</Pill>} · kvalitet {d.quality.score}/100</div>
      <div className="row"><a className="btn sec sm" href={d.previewUrl} target="_blank" rel="noopener">Otvori pregled nacrta ↗</a>{d.publishedUrl && <a className="btn sec sm" href={d.publishedUrl} target="_blank" rel="noopener">Objavljeni sajt ↗</a>}
        <button className="btn" disabled={busy || errors.length > 0} title={errors.length ? 'Ispravite greške kvaliteta' : ''} onClick={() => confirm('Objaviti trenutni nacrt na lokalni host? (simulacija — nije javno)') && run(() => api(`${base}/sites/${siteId}/publish`, { body: {} }), reload)}>Objavi nacrt</button></div></div>
    <div className="tabs" role="tablist" style={{ marginTop: 12 }}>{[['edit', 'Uređivanje'], ['versions', `Verzije (${d.versions.length})`], ['quality', `Kvalitet (${d.quality.issues.length})`], ['settings', 'Podešavanja'], ['deploy', 'Objave']].map(([k, l]) =>
      <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>
    {tab === 'edit' && <div className="grid2" style={{ gridTemplateColumns: 'minmax(0,1fr) 340px' }}>
      <div><div className="row" style={{ marginBottom: 8 }}>
        <label className="sr" htmlFor="pg">Stranica</label><select id="pg" value={page} onChange={(e) => setPage(e.target.value)}>{doc.pages.map((p: any) => <option key={p.id} value={p.slug}>{p.title}</option>)}</select>
        {Object.keys(WIDTHS).map((w) => <button key={w} className={`btn sm ${width === w ? '' : 'sec'}`} onClick={() => setWidth(w as any)} aria-pressed={width === w}>{w}</button>)}
        {ver && <span className="pill warn">prikaz stare verzije</span>}</div>
        <div style={{ display: 'flex', justifyContent: 'center' }}><iframe key={nonce} className="preview" style={{ width: WIDTHS[width] }} title="Pregled sajta" sandbox="" src={`${base}/sites/${siteId}/render?page=${page}${ver ? `&version=${ver}` : ''}&n=${nonce}`} /></div></div>
      <div className="card"><h2>Recite šta da promenim</h2>
        <form onSubmit={(e) => { e.preventDefault(); edit(instr); }} style={{ display: 'grid', gap: 8 }}><label className="sr" htmlFor="ed">Instrukcija</label>
          <textarea id="ed" rows={3} value={instr} onChange={(e) => setInstr(e.target.value)} placeholder={'npr. promeni naslov u "Dobrodošli u Lavandu" i dodaj sekciju česta pitanja'} maxLength={1000} />
          <button className="btn" disabled={busy}>Primeni</button></form>
        {last && <div className="notice small" style={{ marginTop: 8 }}>{last.explanation?.map((x: string, i: number) => <div key={i}>✓ {x}</div>)}{last.unrecognized?.length > 0 && <div>Nisam razumeo: „{last.unrecognized.join('”, „')}”</div>}{!last.applied && last.message && <div>{last.message}</div>}</div>}
        <div className="row" style={{ marginTop: 10 }}>{QUICK.map((q) => <button key={q} className="btn sec sm" disabled={busy} onClick={() => edit(q)}>{q}</button>)}</div>
        <p className="small muted" style={{ marginTop: 10 }}>Uređivač radi po pravilima (nije jezički model). Sadržaj o biznisu dolazi samo iz potvrđenih činjenica.</p>
        <h3>Struktura stranice</h3><ol className="small">{doc.pages.find((p: any) => p.slug === page)?.sections.map((x: any) => <li key={x.id}>{x.type} <span className="muted">({x.variant})</span></li>)}</ol></div>
    </div>}
    {tab === 'versions' && <div className="card tw"><table><thead><tr><th>Verzija</th><th>Promena</th><th>Autor</th><th>Kvalitet</th><th>Vreme</th><th /></tr></thead><tbody>{d.versions.map((v: any) =>
      <tr key={v.id}><td>v{v.number}{v.id === d.draft_version_id && <> <Pill s="info">nacrt</Pill></>}{v.id === d.published_version_id && <> <Pill s="succeeded">objavljeno</Pill></>}</td><td className="small">{v.change_summary}</td><td className="small">{v.created_by.split(':')[0]}</td><td>{v.quality?.score}</td><td className="small">{dt(v.created_at)}</td>
        <td className="row"><button className="btn sec sm" onClick={() => { setVer(v.id); setTab('edit'); }}>Pogledaj</button>{v.id !== d.draft_version_id && <button className="btn sec sm" disabled={busy} onClick={() => run(() => api(`${base}/sites/${siteId}/rollback`, { body: { versionId: v.id } }), reload)}>Vrati u nacrt</button>}</td></tr>)}</tbody></table></div>}
    {tab === 'quality' && <div className="card">{d.quality.issues.length ? <ul>{d.quality.issues.map((i: any, k: number) => <li key={k}><Pill s={i.severity === 'error' ? 'failed' : 'warning'}>{i.severity === 'error' ? 'greška' : 'upozorenje'}</Pill> {i.message}</li>)}</ul> : <Empty>Nema problema. Kontrast, SEO, sadržaj i potvrđenost podataka su u redu.</Empty>}
      <p className="small muted">Greške blokiraju objavljivanje. Proverava se: WCAG kontrast, SEO naslov/opis, privremeni tekst, alt tekst slika, da li su svi podaci i dalje potvrđeni, proizvodi/dostava/uslovi za prodavnice.</p></div>}
    {tab === 'settings' && <div className="card" style={{ display: 'grid', gap: 10 }}>
      <label className="row"><input type="checkbox" checked={d.chat_enabled} onChange={(e) => run(() => api(`${base}/sites/${siteId}`, { method: 'PATCH', body: { chatEnabled: e.target.checked } }), reload)} /> Chat asistent na sajtu</label>
      <label className="row"><input type="checkbox" checked={d.voice_enabled} onChange={(e) => run(() => api(`${base}/sites/${siteId}`, { method: 'PATCH', body: { voiceEnabled: e.target.checked } }), reload)} /> Glasovni asistent na sajtu (WebRTC, lokalni glasovni servis; zahteva i „uključi glasovni asistent” u sadržaju)</label>
      <p className="small">Adresa (lokalno): <code>{d.publishedUrl ?? '—'}</code></p><p className="small">Tajni link pregleda nacrta: <code>{d.previewUrl}</code> <button className="btn sec sm" onClick={() => run(() => api(`${base}/sites/${siteId}`, { method: 'PATCH', body: { regeneratePreviewToken: true } }), reload)}>Novi link</button></p>
      {d.published_version_id && <button className="btn sec" style={{ justifySelf: 'start' }} onClick={() => run(() => api(`${base}/sites/${siteId}/unpublish`, { body: {} }), reload)}>Povuci objavu</button>}
      <button className="btn sec" style={{ justifySelf: 'start' }} onClick={() => run(() => api(`${base}/sites/${siteId}/publish`, { body: { viaAgent: true } }), reload)}>Neka agent predloži objavu (traži odobrenje)</button></div>}
    {tab === 'deploy' && <div className="card">{d.deployments.length ? <table><tbody>{d.deployments.map((x: any) => <tr key={x.id}><td>{dt(x.created_at)}</td><td><Pill s={x.status} /></td><td>{x.target}</td><td className="small">{x.log.join(' · ')}</td></tr>)}</tbody></table> : <Empty>Još nije objavljivano.</Empty>}
      <p className="small muted">„local_simulated” = sajt se servira samo sa vašeg računara (port 4100). Stvarni domen/hosting nisu povezani (zahtevaju odobrenje i trošak).</p></div>}
  </>;
}
