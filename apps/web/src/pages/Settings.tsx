import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, dt, parseMoney } from '../api';
import { useBiz } from '../ctx';
import { useApi, useAction, Loading, Section, Pill, useToast } from '../ui';

export async function reauth(): Promise<boolean> {
  const pw = prompt('Potvrdite lozinku:'); if (!pw) return false;
  try { await api('/api/auth/reauth', { body: { password: pw } }); return true; } catch (e) { alert((e as Error).message); return false; }
}

export function Settings() {
  const [tab, setTab] = useState('general');
  return <Section title="Podešavanja i bezbednost" sub="Dozvole, hitno zaustavljanje, revizija, sesije i podaci.">
    <div className="tabs" role="tablist">{[['general', 'Opšte'], ['perm', 'Dozvole'], ['audit', 'Revizija'], ['security', 'Sesije'], ['data', 'Podaci']].map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>
    {tab === 'general' && <General />}{tab === 'perm' && <Permissions />}{tab === 'audit' && <Audit />}{tab === 'security' && <Sessions />}{tab === 'data' && <Data />}
  </Section>;
}

function General() {
  const { biz, base, refresh, refreshMe } = useBiz(); const { run } = useAction();
  const save = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.currentTarget)) as any;
    run(() => api(base, { method: 'PATCH', body: { name: f.name, quietHours: { start: Number(f.qs), end: Number(f.qe) }, script: f.script } }), refresh); };
  const qh = biz.settings?.quietHours ?? { start: 21, end: 9 };
  const toggleStop = async () => {
    if (biz.emergency_stop) { if (!(await reauth())) return; refreshMe(); }
    else if (!confirm('Hitno zaustavljanje blokira SVE agente, automatizacije i spoljne radnje. Nastaviti?')) return;
    run(() => api(`${base}/emergency-stop`, { body: { active: !biz.emergency_stop } }), refresh);
  };
  return <div className="grid2">
    <form className="card" onSubmit={save} style={{ display: 'grid', gap: 8 }}><h2>Biznis</h2><label className="f">Naziv<input name="name" defaultValue={biz.name} required minLength={2} /></label>
      <div className="row"><label className="f">Tihi sati od<input name="qs" type="number" min={0} max={23} defaultValue={qh.start} /></label><label className="f">do<input name="qe" type="number" min={0} max={23} defaultValue={qh.end} /></label></div>
      <p className="small muted">U tihim satima AI ne šalje netransakcione poruke bez vašeg odobrenja.</p>
      <label className="f">Pismo<select name="script" defaultValue={biz.region?.script ?? 'latin'}><option value="latin">Latinica</option><option value="cyrillic">Ćirilica</option></select></label><button className="btn">Sačuvaj</button></form>
    <div className="card"><h2>Hitno zaustavljanje</h2><p>Status: {biz.emergency_stop ? <Pill s="blocked">AKTIVNO — sve je zaustavljeno</Pill> : <Pill s="active">normalan rad</Pill>}</p>
      <p className="small">Zaustavlja sve agente, automatizacije, slanje poruka i glas. Uključivanje je uvek dozvoljeno; za nastavak rada potrebna je potvrda lozinke.</p>
      <button className={`btn ${biz.emergency_stop ? '' : 'danger'}`} onClick={toggleStop}>{biz.emergency_stop ? 'Nastavi rad' : 'Zaustavi sve'}</button></div></div>;
}

function Permissions() {
  const { base } = useBiz(); const p = useApi<any>(`${base}/permissions`); const { run, busy } = useAction(); const { push } = useToast();
  const add = async (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.currentTarget)) as any; const form = e.currentTarget;
    const limits: any = {}; if (f.maxPerDay) limits.maxPerDay = Number(f.maxPerDay); if (f.maxSpend) limits.maxSpendMinor = parseMoney(f.maxSpend);
    if (limits.maxSpendMinor > 0) { push('warn', 'Dozvola troška traži potvrdu lozinke.'); if (!(await reauth())) return; }
    run(() => api(`${base}/permissions`, { body: { scopeType: f.scopeType, scopeKey: f.scopeKey || null, actionType: f.actionType, effect: f.effect, limits, note: f.note || undefined } }), () => { form.reset(); p.reload(); }); };
  if (!p.data) return <Loading />;
  const EF: Record<string, string> = { allow: 'dozvoli', require_approval: 'traži odobrenje', deny: 'zabrani' };
  return <div className="grid2" style={{ gridTemplateColumns: 'minmax(0,1fr) 320px' }}>
    <div className="card tw"><table><thead><tr><th>Opseg</th><th>Radnja</th><th>Efekat</th><th>Ograničenja</th><th>Aktivno</th><th /></tr></thead><tbody>{p.data.rules.map((r: any) =>
      <tr key={r.id}><td>{r.scope_type}{r.scope_key && `: ${r.scope_key}`}</td><td>{p.data.actions.find((a: any) => a.key === r.action_type)?.sr ?? r.action_type}<div className="small muted">{r.note}</div></td><td><Pill s={r.effect === 'deny' ? 'denied' : r.effect === 'allow' ? 'active' : 'needs_approval'}>{EF[r.effect]}</Pill></td>
        <td className="small">{r.limits?.maxPerDay !== undefined && `≤${r.limits.maxPerDay}/dan `}{r.limits?.maxSpendMinor !== undefined && `trošak ≤${r.limits.maxSpendMinor / 100} RSD`}</td>
        <td><input type="checkbox" aria-label="Aktivno" checked={r.active} onChange={(e) => run(() => api(`${base}/permissions/${r.id}`, { method: 'PATCH', body: { active: e.target.checked } }), p.reload)} /></td>
        <td><button className="btn danger sm" onClick={() => run(() => api(`${base}/permissions/${r.id}`, { method: 'DELETE' }), p.reload)}>×</button></td></tr>)}</tbody></table>
      <p className="small muted">Neka pravila su ugrađena i ne mogu se isključiti: AI nikada ne troši novac bez izričito podešenog limita (podrazumevano 0), povraćaj novca i brisanje podataka može samo vlasnik, a objava sajta i promena cena uvek traže odobrenje.</p></div>
    <form className="card" onSubmit={add} style={{ display: 'grid', gap: 8, alignSelf: 'start' }}><h2>Novo pravilo</h2>
      <label className="f">Opseg<select name="scopeType"><option value="global">Svi</option><option value="agent">Agent</option><option value="integration">Integracija</option><option value="automation">Automatizacija</option></select></label>
      <label className="f">Ključ opsega (npr. communication)<input name="scopeKey" /></label>
      <label className="f">Radnja<select name="actionType"><option value="*">Sve radnje</option>{p.data.actions.map((a: any) => <option key={a.key} value={a.key}>{a.sr}</option>)}</select></label>
      <label className="f">Efekat<select name="effect"><option value="require_approval">Traži odobrenje</option><option value="deny">Zabrani</option><option value="allow">Dozvoli</option></select></label>
      <div className="row"><label className="f">Najviše dnevno<input name="maxPerDay" type="number" min={0} style={{ width: 100 }} /></label><label className="f">Limit troška (RSD)<input name="maxSpend" style={{ width: 110 }} /></label></div>
      <label className="f">Napomena<input name="note" /></label><button className="btn" disabled={busy}>Dodaj</button></form></div>;
}

function Audit() {
  const { base } = useBiz(); const a = useApi<any[]>(`${base}/audit?limit=200`); const { run } = useAction(); const { push } = useToast();
  const verify = () => run(async () => { const r = await api<any>(`${base}/audit/verify`); push(r.ok ? 'ok' : 'err', r.ok ? `Lanac revizije je ispravan (${r.checked} zapisa).` : `Lanac je PREKINUT kod zapisa ${r.brokenAt}!`); return null; });
  return <div className="card tw"><div className="row" style={{ justifyContent: 'space-between' }}><p className="small muted">Svaki zapis je povezan heš-lancem — naknadna izmena se otkriva.</p><button className="btn sec" onClick={verify}>Proveri integritet</button></div>
    {!a.data ? <Loading /> : <table className="small"><thead><tr><th>Vreme</th><th>Ko</th><th>Događaj</th><th>Predmet</th><th>Detalji</th></tr></thead><tbody>{a.data.map((x) =>
      <tr key={x.id}><td>{dt(x.created_at)}</td><td>{x.actor_type}{x.actor_id && x.actor_type !== 'owner' ? `: ${x.actor_id}` : ''}</td><td>{x.event_type}</td><td>{x.subject_type} {x.subject_id?.slice?.(0, 8)}</td><td style={{ maxWidth: 360, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{x.data ? JSON.stringify(x.data) : ''}</td></tr>)}</tbody></table>}</div>;
}

function Sessions() {
  const s = useApi<any[]>('/api/auth/sessions'); const { run } = useAction();
  return <div className="card"><h2>Aktivne sesije</h2>{!s.data ? <Loading /> : <ul>{s.data.map((x) => <li key={x.id}>{x.current && <Pill s="active">ova</Pill>} {x.user_agent?.slice(0, 60)} · {x.ip} · aktivna {dt(x.last_seen_at)}</li>)}</ul>}
    <button className="btn sec" onClick={() => run(() => api('/api/auth/sessions/revoke-others', { body: {} }), s.reload)}>Odjavi sve ostale sesije</button>
    <p className="small muted">Sesija ističe posle neaktivnosti; osetljive radnje (nastavak posle hitnog zaustavljanja, povraćaj, limit troška, brisanje) traže ponovnu potvrdu lozinke.</p></div>;
}

function Data() {
  const { biz, base } = useBiz(); const nav = useNavigate(); const { run } = useAction();
  const del = async () => { const n = prompt(`Brisanje je TRAJNO. Upišite tačan naziv biznisa („${biz.name}”) za potvrdu:`); if (n !== biz.name) return; if (!(await reauth())) return;
    run(() => api(base, { method: 'DELETE', body: { confirmName: n } }), () => nav('/')); };
  return <div className="grid2"><div className="card"><h2>Izvoz podataka</h2><p className="small">Preuzmite sve podatke ovog biznisa u JSON formatu.</p><a className="btn sec" href={`${base}/export`} download>Preuzmi izvoz</a></div>
    <div className="card"><h2>Brisanje biznisa</h2><p className="small">Trajno briše biznis i sve njegove podatke (kupce, poruke, sajtove, narudžbine). Zapis o brisanju ostaje u reviziji vlasnika.</p><button className="btn danger" onClick={del}>Obriši biznis</button></div></div>;
}
