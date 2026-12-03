import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, dt } from '../api';
import { useBiz } from '../ctx';
import { useApi, useAction, Loading, Empty, Section, Pill } from '../ui';

const CAT_SR: Record<string, string> = { identity: 'Identitet', service: 'Usluge', hours: 'Radno vreme', location: 'Lokacija', contact: 'Kontakt', policy: 'Pravila poslovanja', faq: 'Česta pitanja', brand: 'Brend', audience: 'Publika', other: 'Ostalo' };
const DAYS: [string, string][] = [['mon', 'Pon'], ['tue', 'Uto'], ['wed', 'Sre'], ['thu', 'Čet'], ['fri', 'Pet'], ['sat', 'Sub'], ['sun', 'Ned']];
const show = (v: any) => v?.text ?? v?.name ? `${v.name ?? v.text}${v.price_minor ? ` — ${(v.price_minor / 100).toLocaleString('sr-RS')} RSD` : ''}` : v?.q ? `${v.q} → ${v.a}` : v?.closed ? 'zatvoreno' : v?.open ? `${v.open}–${v.close}` : v?.hex ?? JSON.stringify(v);

export function Brain() {
  const [sp] = useSearchParams();
  const [tab, setTab] = useState(sp.get('onboarding') ? 'onboarding' : 'facts');
  return <Section title="Business Brain" sub="Znanje o vašem biznisu. AI koristi samo POTVRĐENE činjenice; sve što izvuče iz dokumenata čeka vašu potvrdu. Znanje se nikada ne prenosi između biznisa.">
    <div className="tabs" role="tablist">{[['facts', 'Činjenice'], ['onboarding', 'Upitnik'], ['docs', 'Dokumenti'], ['rules', 'Pravila'], ['overview', '5 kategorija znanja']].map(([k, l]) =>
      <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>
    {tab === 'facts' && <Facts />}{tab === 'onboarding' && <Onboarding done={() => setTab('facts')} />}{tab === 'docs' && <Docs />}{tab === 'rules' && <Rules />}{tab === 'overview' && <Overview />}
  </Section>;
}

function Facts() {
  const { base } = useBiz(); const [status, setStatus] = useState('');
  const f = useApi<any[]>(`${base}/brain/facts${status ? `?status=${status}` : ''}`); const { run } = useAction();
  const patch = (id: string, body: any) => run(() => api(`${base}/brain/facts/${id}`, { method: 'PATCH', body }), f.reload)
    .then((r) => { if (r === undefined && body.status === 'confirmed' && confirm('Postoji konflikt sa drugom potvrđenom vrednošću. Zameniti staru vrednost?')) run(() => api(`${base}/brain/facts/${id}`, { method: 'PATCH', body: { ...body, replace: true } }), f.reload); });
  const add = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const x = Object.fromEntries(new FormData(e.currentTarget)) as any; const form = e.currentTarget;
    run(() => api(`${base}/brain/facts`, { body: { category: x.category, key: x.key, value: { text: x.text }, replace: true } }), () => { form.reset(); f.reload(); }); };
  return <div className="grid2" style={{ gridTemplateColumns: 'minmax(0,1fr) 300px' }}>
    <div className="card tw"><div className="row" style={{ marginBottom: 8 }}><label className="f">Status<select value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Svi</option><option value="unverified">Nepotvrđeni</option><option value="confirmed">Potvrđeni</option><option value="outdated">Zastareli</option><option value="rejected">Odbijeni</option></select></label></div>
      {!f.data ? <Loading /> : !f.data.length ? <Empty>Nema činjenica.</Empty> : <table><thead><tr><th>Kategorija</th><th>Vrednost</th><th>Izvor</th><th>Status</th><th /></tr></thead><tbody>{f.data.map((x) =>
        <tr key={x.id}><td>{CAT_SR[x.category] ?? x.category}<div className="small muted">{x.key}</div></td><td style={{ maxWidth: 360 }}>{show(x.value)}</td><td className="small">{x.source_type}{x.source_ref && <div className="muted">{x.source_ref}</div>}</td><td><Pill s={x.status} /></td>
          <td className="row">{x.status !== 'confirmed' && <button className="btn sm" onClick={() => patch(x.id, { status: 'confirmed' })}>Potvrdi</button>}
            {x.status === 'unverified' && <button className="btn sec sm" onClick={() => patch(x.id, { status: 'rejected' })}>Odbij</button>}
            {x.status === 'confirmed' && <button className="btn sec sm" onClick={() => patch(x.id, { status: 'outdated' })}>Zastarelo</button>}
            <button className="btn danger sm" aria-label="Obriši činjenicu" onClick={() => confirm('Trajno obrisati?') && run(() => api(`${base}/brain/facts/${x.id}`, { method: 'DELETE' }), f.reload)}>×</button></td></tr>)}</tbody></table>}</div>
    <form className="card" onSubmit={add} style={{ display: 'grid', gap: 8 }}><h2>Dodaj činjenicu</h2>
      <label className="f">Kategorija<select name="category">{Object.entries(CAT_SR).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <label className="f">Ključ<input name="key" required pattern="[a-z0-9_\-]+" placeholder="npr. parking" /></label>
      <label className="f">Tekst<textarea name="text" required rows={3} maxLength={1000} /></label><button className="btn">Sačuvaj kao potvrđeno</button></form></div>;
}

function Onboarding({ done }: { done: () => void }) {
  const { base } = useBiz(); const { run, busy } = useAction();
  const [services, setServices] = useState([{ name: '', price: '' }]); const [faq, setFaq] = useState([{ q: '', a: '' }]);
  const submit = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const fd = new FormData(e.currentTarget); const g = (k: string) => String(fd.get(k) ?? '').trim() || undefined;
    const hours: Record<string, any> = {};
    for (const [d] of DAYS) { const o = g(`${d}_open`), c = g(`${d}_close`); if (fd.get(`${d}_closed`)) hours[d] = { closed: true }; else if (o && c) hours[d] = { open: o, close: c }; }
    const body: any = { description: g('description'), tagline: g('tagline'), address: g('address'), city: g('city'), phone: g('phone'), email: g('email'), tone: g('tone'), audience: g('audience'), primaryColor: g('color'),
      services: services.filter((s) => s.name.trim()).map((s) => ({ name: s.name.trim(), price: s.price.trim() || undefined })), faq: faq.filter((x) => x.q.trim().length >= 3 && x.a.trim()), hours };
    const pol: Record<string, string> = {}; if (g('pol_cancel')) pol['Otkazivanje'] = g('pol_cancel')!; if (g('pol_return')) pol['Povraćaj'] = g('pol_return')!; if (Object.keys(pol).length) body.policies = pol;
    run(() => api(`${base}/brain/onboarding`, { body }), done); };
  return <form className="card" onSubmit={submit} style={{ display: 'grid', gap: 10, maxWidth: 820 }}>
    <p className="muted small">Odgovori iz upitnika se čuvaju kao potvrđene činjenice (vi ste izvor). Popunite samo ono što je tačno; prazna polja se preskaču.</p>
    <label className="f">Kratak opis biznisa<textarea name="description" rows={2} maxLength={1000} /></label><label className="f">Slogan<input name="tagline" maxLength={160} /></label>
    <div className="row"><label className="f" style={{ flex: 2 }}>Adresa<input name="address" /></label><label className="f">Grad<input name="city" /></label></div>
    <div className="row"><label className="f">Telefon<input name="phone" /></label><label className="f">Email<input name="email" type="email" /></label><label className="f">Boja brenda<input name="color" type="color" defaultValue="#4f46e5" /></label></div>
    <fieldset><legend>Usluge / ponuda</legend>{services.map((s, i) => <div key={i} className="row"><input aria-label="Naziv usluge" placeholder="Naziv" value={s.name} onChange={(e) => setServices(services.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} />
      <input aria-label="Cena" placeholder="Cena (npr. 2.500)" value={s.price} onChange={(e) => setServices(services.map((x, j) => j === i ? { ...x, price: e.target.value } : x))} style={{ width: 140 }} /></div>)}
      <button type="button" className="btn sec sm" onClick={() => setServices([...services, { name: '', price: '' }])}>+ usluga</button></fieldset>
    <fieldset><legend>Radno vreme</legend><div className="hours">{DAYS.map(([d, l]) => <div key={d} className="row"><span style={{ width: 36 }}>{l}</span><input aria-label={`${l} od`} name={`${d}_open`} type="time" /><input aria-label={`${l} do`} name={`${d}_close`} type="time" /><label className="small"><input type="checkbox" name={`${d}_closed`} /> zatvoreno</label></div>)}</div></fieldset>
    <fieldset><legend>Česta pitanja</legend>{faq.map((x, i) => <div key={i} className="row"><input aria-label="Pitanje" placeholder="Pitanje" value={x.q} onChange={(e) => setFaq(faq.map((y, j) => j === i ? { ...y, q: e.target.value } : y))} style={{ flex: 1 }} />
      <input aria-label="Odgovor" placeholder="Odgovor" value={x.a} onChange={(e) => setFaq(faq.map((y, j) => j === i ? { ...y, a: e.target.value } : y))} style={{ flex: 2 }} /></div>)}
      <button type="button" className="btn sec sm" onClick={() => setFaq([...faq, { q: '', a: '' }])}>+ pitanje</button></fieldset>
    <div className="row"><label className="f" style={{ flex: 1 }}>Pravilo otkazivanja<input name="pol_cancel" /></label><label className="f" style={{ flex: 1 }}>Pravilo povraćaja<input name="pol_return" /></label></div>
    <div className="row"><label className="f" style={{ flex: 1 }}>Ton komunikacije<input name="tone" placeholder="npr. topao, ljubazan, persiranje" /></label><label className="f" style={{ flex: 1 }}>Ciljna publika<input name="audience" /></label></div>
    <button className="btn" disabled={busy}>Sačuvaj odgovore</button></form>;
}

function Docs() {
  const { base } = useBiz(); const d = useApi<any[]>(`${base}/brain/documents`); const { run, busy } = useAction();
  const up = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const form = e.currentTarget; const fd = new FormData(form); run(() => api(`${base}/brain/documents`, { form: fd }), () => { form.reset(); d.reload(); }); };
  return <div className="card"><form onSubmit={up} className="row"><input type="file" name="file" required accept=".txt,.md,.csv,text/plain,text/markdown,text/csv" aria-label="Dokument" /><button className="btn" disabled={busy}>Otpremi i analiziraj</button></form>
    <p className="small muted">Podržano: .txt, .md, .csv do 2 MB. Sadržaj dokumenta se tretira kao nepouzdan — iz njega se samo predlažu činjenice (čekaju potvrdu); uputstva unutar dokumenta se ignorišu. PDF/ZIP nisu podržani u MVP-u; izvršni fajlovi idu u karantin.</p>
    {!d.data ? <Loading /> : !d.data.length ? <Empty>Nema dokumenata.</Empty> : <table><thead><tr><th>Fajl</th><th>Veličina</th><th>Status</th><th>Datum</th><th /></tr></thead><tbody>{d.data.map((x) =>
      <tr key={x.id}><td>{x.filename}</td><td>{Math.ceil(x.size / 1024)} KB</td><td><Pill s={x.parse_status === 'parsed' ? 'confirmed' : x.parse_status === 'quarantined' ? 'blocked' : 'warning'}>{x.parse_status}</Pill> {x.quarantine_reason && <span className="small muted">{x.quarantine_reason}</span>}</td><td>{dt(x.created_at)}</td>
        <td><button className="btn danger sm" onClick={() => confirm('Obrisati dokument i nepotvrđene činjenice iz njega?') && run(() => api(`${base}/brain/documents/${x.id}`, { method: 'DELETE' }), d.reload)}>Obriši</button></td></tr>)}</tbody></table>}</div>;
}

function Rules() {
  const { base } = useBiz(); const r = useApi<any[]>(`${base}/brain/rules`); const { run } = useAction();
  const add = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const x = Object.fromEntries(new FormData(e.currentTarget)) as any; const form = e.currentTarget; run(() => api(`${base}/brain/rules`, { body: x }), () => { form.reset(); r.reload(); }); };
  return <div className="card"><form onSubmit={add} className="row" style={{ alignItems: 'end' }}><label className="f" style={{ flex: 1 }}>Pravilo<input name="text" required minLength={3} placeholder="npr. Nikada ne nudi popust veći od 10%" /></label>
    <label className="f">Vrsta<select name="kind"><option value="instruction">Uputstvo</option><option value="restriction">Zabrana</option></select></label><button className="btn">Dodaj</button></form>
    {!r.data ? <Loading /> : <ul>{r.data.map((x) => <li key={x.id} className="row" style={{ justifyContent: 'space-between' }}><span><Pill s={x.kind === 'restriction' ? 'warning' : 'info'}>{x.kind === 'restriction' ? 'zabrana' : 'uputstvo'}</Pill> {x.text}</span>
      <span className="row"><label className="small"><input type="checkbox" checked={x.active} onChange={(e) => run(() => api(`${base}/brain/rules/${x.id}`, { method: 'PATCH', body: { active: e.target.checked } }), r.reload)} /> aktivno</label>
        <button className="btn danger sm" onClick={() => run(() => api(`${base}/brain/rules/${x.id}`, { method: 'DELETE' }), r.reload)}>Obriši</button></span></li>)}</ul>}</div>;
}

function Overview() {
  const { base } = useBiz(); const o = useApi<any>(`${base}/knowledge/overview`);
  if (!o.data) return <Loading />;
  const n = (rows: any[], s: string) => rows.find((x) => x.status === s)?.n ?? 0;
  return <div className="grid3">
    <div className="card"><h2>1. Opšte znanje o delatnosti</h2><p className="small muted">Sintetičke smernice za industriju — ne sadrže podatke drugih biznisa.</p><ul className="small">{o.data.industry.map((x: any, i: number) => <li key={i}><strong>{x.topic}:</strong> {x.content}</li>)}</ul></div>
    <div className="card"><h2>2. Znanje o vašem biznisu</h2><p>Potvrđeno: <strong>{n(o.data.business, 'confirmed')}</strong> · nepotvrđeno: {n(o.data.business, 'unverified')} · zastarelo: {n(o.data.business, 'outdated')}</p></div>
    <div className="card"><h2>3. Znanje o kupcima</h2><p>Kupaca: <strong>{o.data.customers}</strong></p><p className="small muted">Samo za ovaj biznis; vidljivo u odeljku Kupci.</p></div>
    <div className="card"><h2>4. Naučene lekcije</h2><p>Potvrđene: {n(o.data.learning, 'validated')} · kandidati: {n(o.data.learning, 'candidate')} · zapažanja: {n(o.data.learning, 'observation')}</p></div>
    <div className="card"><h2>5. Vaša pravila i uputstva</h2><p>Aktivnih pravila: <strong>{o.data.rules}</strong></p></div>
  </div>;
}
