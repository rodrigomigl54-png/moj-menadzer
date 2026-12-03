import { useState, type FormEvent } from 'react';
import { api, dt, money } from '../api';
import { useBiz } from '../ctx';
import { useApi, useAction, Loading, Empty, Section, Pill } from '../ui';

export function Customers() {
  const { base } = useBiz();
  const [segment, setSegment] = useState('all'); const [q, setQ] = useState(''); const [sel, setSel] = useState<string | null>(null);
  const list = useApi<any>(`${base}/customers?segment=${segment}${q ? `&q=${encodeURIComponent(q)}` : ''}`);
  const c = useApi<any>(sel ? `${base}/customers/${sel}` : null);
  const { run, busy } = useAction();
  const add = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.currentTarget)) as any; const form = e.currentTarget;
    run(() => api(`${base}/customers`, { body: { name: f.name, email: f.email || null, phone: f.phone || null } }), () => { form.reset(); list.reload(); }); };
  const consent = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.currentTarget)) as any;
    run(() => api(`${base}/customers/${sel}/consents`, { body: f }), c.reload); };
  return <Section title="Kupci" sub="Segmentacija i istorija kupaca. Čuvamo samo podatke potrebne za posao.">
    <div className="split">
      <div className="card" style={{ padding: 0 }}>
        <div style={{ padding: 10, display: 'grid', gap: 8 }}>
          <label className="f small">Segment<select value={segment} onChange={(e) => setSegment(e.target.value)}>{list.data?.segments.map((s: any) => <option key={s.key} value={s.key}>{s.sr}</option>)}</select></label>
          <label className="sr" htmlFor="cq">Pretraga</label><input id="cq" placeholder="Pretraga…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="list">{!list.data ? <Loading /> : !list.data.customers.length ? <p className="muted" style={{ padding: 10 }}>Nema kupaca u segmentu.</p> : list.data.customers.map((x: any) =>
          <button key={x.id} className={`item ${sel === x.id ? 'sel' : ''}`} onClick={() => setSel(x.id)}><strong>{x.name}</strong> <Pill s={x.status} /><div className="small muted">{x.email ?? x.phone ?? '—'}</div></button>)}</div>
        <form onSubmit={add} style={{ padding: 10, display: 'grid', gap: 6, borderTop: '1px solid var(--border)' }}><strong className="small">Novi kupac</strong>
          <input name="name" placeholder="Ime" required aria-label="Ime" /><input name="email" type="email" placeholder="Email (opciono)" aria-label="Email" /><input name="phone" placeholder="Telefon (opciono)" aria-label="Telefon" />
          <button className="btn sm" disabled={busy}>Dodaj</button></form>
      </div>
      <div className="card">{!sel ? <Empty>Izaberite kupca.</Empty> : !c.data ? <Loading /> : <>
        <div className="row" style={{ justifyContent: 'space-between' }}><h2>{c.data.name}</h2>
          <div className="row"><label className="sr" htmlFor="cst">Status</label><select id="cst" value={c.data.status} onChange={(e) => run(() => api(`${base}/customers/${sel}`, { method: 'PATCH', body: { status: e.target.value } }), () => { c.reload(); list.reload(); })}>
            {['lead', 'active', 'vip', 'inactive', 'blocked'].map((s) => <option key={s}>{s}</option>)}</select>
            <button className="btn danger sm" onClick={() => confirm('Trajno obrisati kupca i njegove razgovore?') && run(() => api(`${base}/customers/${sel}`, { method: 'DELETE' }), () => { setSel(null); list.reload(); })}>Obriši</button></div></div>
        <p className="small muted">{c.data.email} {c.data.phone} · poslednja aktivnost {dt(c.data.last_activity_at)}</p>
        <h3>Narudžbine</h3>{c.data.orders.length ? <table><tbody>{c.data.orders.map((o: any) => <tr key={o.id}><td>#{o.number}</td><td><Pill s={o.status} /></td><td>{money(o.total_minor, o.currency)}</td><td className="small">{dt(o.created_at)}</td></tr>)}</tbody></table> : <p className="muted small">Nema.</p>}
        <h3>Razgovori</h3>{c.data.conversations.length ? <ul className="small">{c.data.conversations.map((v: any) => <li key={v.id}>{v.channel}: {v.subject ?? ''} <Pill s={v.status} /></li>)}</ul> : <p className="muted small">Nema.</p>}
        <h3>Saglasnosti</h3>{c.data.consents.length ? <table className="small"><tbody>{c.data.consents.map((s: any, i: number) => <tr key={i}><td>{s.purpose}</td><td>{s.channel}</td><td><Pill s={s.state === 'granted' ? 'succeeded' : 'denied'}>{s.state}</Pill></td><td>{s.source}: {s.evidence}</td><td>{dt(s.recorded_at)}</td></tr>)}</tbody></table> : <p className="muted small">Nema zabeleženih saglasnosti.</p>}
        <form onSubmit={consent} className="row" style={{ alignItems: 'end', marginTop: 8 }}>
          <label className="f small">Svrha<select name="purpose"><option value="marketing">Promotivne</option><option value="support">Podrška</option><option value="transactional">Transakcione</option></select></label>
          <label className="f small">Kanal<select name="channel"><option value="all">Svi</option><option>email</option><option>whatsapp</option><option>instagram</option><option>facebook</option></select></label>
          <label className="f small">Stanje<select name="state"><option value="granted">Data</option><option value="withdrawn">Povučena</option></select></label>
          <label className="f small" style={{ flex: 1 }}>Dokaz (kako/kada)<input name="evidence" required minLength={3} maxLength={500} placeholder="npr. potpisan obrazac 3.12." /></label>
          <button className="btn sm" disabled={busy}>Zabeleži</button></form>
        <h3 style={{ marginTop: 12 }}>Follow-up</h3>{c.data.followups.length ? <ul className="small">{c.data.followups.map((f: any) => <li key={f.id}>{f.title} <Pill s={f.status} /></li>)}</ul> : <p className="muted small">Nema.</p>}
      </>}</div>
    </div>
  </Section>;
}
