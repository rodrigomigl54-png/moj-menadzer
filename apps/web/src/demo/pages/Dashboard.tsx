import { Link } from 'react-router-dom';
import { Pill } from '../../ui';
import { Head, Icon } from '../components';
import { useBiz } from '../store';
import { dailySummary, openRecs } from '../recs';
import { INDUSTRY_SR, SITE_TYPE_SR, DAY_SR, CHANNEL_SR } from '../types';
import { ago, money } from '../util';

export const MODULES: { to: string; icon: string; title: string; text: string; later?: boolean }[] = [
  { to: '/profil', icon: 'user', title: 'Poslovni profil', text: 'Naziv, delatnost, kontakt, radno vreme' },
  { to: '/brain', icon: 'brain', title: 'Business Brain', text: 'Centralno znanje o biznisu' },
  { to: '/katalog', icon: 'box', title: 'Proizvodi i usluge', text: 'Cene, kategorije, zalihe' },
  { to: '/sajt', icon: 'globe', title: 'Website Builder', text: 'Predlozi dizajna, izmene, verzije' },
  { to: '/inbox', icon: 'inbox', title: 'Inbox (simulacija)', text: 'Razgovori sa kupcima' },
  { to: '/menadzer', icon: 'spark', title: 'AI menadžer i dozvole', text: 'Agenti, preporuke, hitno zaustavljanje' },
  { to: '/sledece-faze', icon: 'rocket', title: 'Sledeće faze', text: 'Glas, plaćanja, prave integracije…', later: true },
];

export function Dashboard() {
  const b = useBiz(); const p = b.profile;
  const recs = openRecs(b);
  const waiting = b.conversations.filter((c) => c.status !== 'resolved' && c.messages.at(-1)?.from === 'customer');
  const low = b.products.filter((x) => x.active && x.kind === 'physical' && x.stock !== null && x.stock <= 3);
  const stockValue = b.products.filter((x) => x.kind === 'physical').reduce((s, x) => s + x.priceMinor * Math.max(0, x.stock ?? 0), 0);
  const lastV = b.site.versions.at(-1);
  const today = new Date().toLocaleDateString('sr-Latn-RS', { weekday: 'long', day: 'numeric', month: 'long' });
  const todayKey = (['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const)[new Date().getDay()];
  const th = p.hours.find((h) => h.day === todayKey);
  const kpi = (icon: string, l: string, v: string | number, s: string, to: string) => <Link to={to} className="card kpi" style={{ textDecoration: 'none', color: 'inherit' }}><span className="l muted"><Icon n={icon} size={15} />{l}</span><span className="v">{v}</span><span className="s">{s}</span></Link>;
  return <>
    <Head crumb={today} title={`Dobar dan — ${p.name}`} sub="Pregled poslovanja iz demo podataka. Sve brojke se računaju iz onoga što unesete u ovom pregledaču." />
    <div className="stack">
      <div className="card hero-card">
        <div className="row" style={{ alignItems: 'flex-start', justifyContent: 'space-between' }}>
          <div style={{ minWidth: 0, flex: '1 1 320px' }}>
            <div className="row small"><Pill s="info">{SITE_TYPE_SR[p.siteType]}</Pill><span className="muted">{INDUSTRY_SR[p.industry] ?? p.industry}</span></div>
            <h2 style={{ fontSize: '1.3rem', margin: '8px 0 4px' }}>{p.tagline || p.name}</h2>
            <p className="muted" style={{ margin: 0 }}>{p.description || 'Opis biznisa još nije unet.'}</p>
            <p className="small" style={{ marginBottom: 0 }}>{[p.address && `${p.address}${p.city ? `, ${p.city}` : ''}`, p.phone, p.email].filter(Boolean).join(' · ') || <span className="muted">Kontakt podaci nisu uneti.</span>}</p>
          </div>
          <div className="gap8 small" style={{ minWidth: 200 }}>
            <span className="muted">Danas ({th ? DAY_SR[th.day] : '—'})</span>
            <strong>{p.siteType === 'digital_store' && p.hours.every((h) => h.closed) ? 'Online, bez radnog vremena' : th && !th.closed ? `Otvoreno ${th.open}–${th.close}` : 'Zatvoreno'}</strong>
            <Link to="/profil" className="btn sec sm"><Icon n="edit" size={15} />Uredi profil</Link>
          </div>
        </div>
      </div>
      <div className="kpis">
        {kpi('box', 'Usluge', b.services.filter((s) => s.active).length, `${b.services.length} ukupno`, '/katalog')}
        {kpi('layers', 'Proizvodi', b.products.filter((s) => s.active).length, low.length ? `${low.length} sa niskom zalihom` : `${b.products.length} ukupno`, '/katalog')}
        {kpi('clock', 'Vrednost zaliha', money(stockValue), 'po prodajnim cenama', '/katalog')}
        {kpi('inbox', 'Čeka odgovor', waiting.length, `${b.conversations.filter((c) => c.status !== 'resolved').length} otvorenih razgovora`, '/inbox')}
        {kpi('brain', 'Business Brain', b.facts.length, 'sačuvanih informacija', '/brain')}
        {kpi('globe', 'Sajt', lastV ? `v${lastV.n}` : '—', lastV ? `sačuvano ${ago(lastV.createdAt)}` : 'još nije napravljen', '/sajt')}
      </div>
      <div className="grid2">
        <div className="card">
          <div className="card-h"><h2><Icon n="check" />Zadaci i obaveštenja</h2><Link to="/menadzer" className="btn ghost sm">Sve preporuke</Link></div>
          {b.stopped && <div className="notice err small">Hitno zaustavljanje je aktivno — agenti trenutno ne daju preporuke.</div>}
          {!b.stopped && recs.length === 0 && <p className="muted">Nema otvorenih zadataka. Sve izgleda uredno.</p>}
          {recs.slice(0, 6).map((r) => <div className="list-item" key={r.id}>
            <span className={`dot ${r.severity === 'high' ? 'err' : r.severity === 'medium' ? 'warn' : 'ok'}`} style={{ marginTop: 7 }} />
            <div className="body"><div className="title">{r.title}</div><div className="small muted">{r.reason}</div></div>
            {r.effect.kind === 'navigate' ? <Link className="btn sec sm nowrap" to={r.effect.to}>{r.effect.label}</Link> : <Link className="btn sec sm nowrap" to="/menadzer">Pregledaj</Link>}
          </div>)}
        </div>
        <div className="stack">
          <div className="card">
            <div className="card-h"><h2><Icon n="spark" />Dnevni pregled</h2><span className="chip">pravila, ne AI model</span></div>
            <ul style={{ margin: 0, paddingLeft: 18 }} className="gap8">{dailySummary(b).map((l) => <li key={l}>{l}</li>)}</ul>
          </div>
          <div className="card">
            <div className="card-h"><h2><Icon n="inbox" />Najnovije poruke</h2><Link to="/inbox" className="btn ghost sm">Inbox</Link></div>
            {b.conversations.length === 0 && <p className="muted">Nema razgovora.</p>}
            {[...b.conversations].sort((x, y) => (y.messages.at(-1)?.at ?? '').localeCompare(x.messages.at(-1)?.at ?? '')).slice(0, 3).map((c) => <div className="list-item" key={c.id}>
              <div className="body"><div className="title">{c.customer} <span className="chip">{CHANNEL_SR[c.channel]}</span></div><div className="small muted">{c.messages.at(-1)?.text}</div></div>
              <span className="tiny muted nowrap">{ago(c.messages.at(-1)!.at)}</span></div>)}
          </div>
        </div>
      </div>
      <div className="card">
        <div className="card-h"><h2><Icon n="layers" />Moduli</h2><span className="small muted">Faza 1 — osnovni MVP</span></div>
        <div className="modules">{MODULES.map((m) => <Link key={m.to} to={m.to} className={`module${m.later ? ' later' : ''}`}><span className="mi"><Icon n={m.icon} /></span><span><span className="mt">{m.title}</span><br /><span className="md">{m.text}</span><br />{m.later ? <span className="chip">nije u ovoj fazi</span> : <span className="chip link">aktivan u demo-u</span>}</span></Link>)}</div>
      </div>
      <div className="card">
        <div className="card-h"><h2><Icon n="clock" />Nedavne aktivnosti</h2></div>
        {b.log.slice(0, 6).map((l) => <div className="list-item small" key={l.id}><span className="muted nowrap" style={{ minWidth: 92 }}>{ago(l.at)}</span><div className="body"><strong>{l.actor}:</strong> {l.text}</div></div>)}
      </div>
    </div></>;
}
