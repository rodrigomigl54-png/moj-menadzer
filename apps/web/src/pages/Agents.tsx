import { useState } from 'react';
import { api, dt } from '../api';
import { useBiz } from '../ctx';
import { useApi, useAction, Loading, Section, Pill, STATUS_SR } from '../ui';

const AUT: Record<string, string> = { observe: 'Posmatra (samo izveštava)', recommend: 'Preporučuje (traži odobrenje)', autonomous: 'Samostalno (u okviru pravila)' };
const ORDER = ['observe', 'recommend', 'autonomous'];
export function Agents() {
  const { base } = useBiz(); const a = useApi<any[]>(`${base}/agents`); const { run } = useAction(); const [hist, setHist] = useState<string | null>(null);
  const h = useApi<any[]>(hist ? `${base}/agents/${hist}/history` : null);
  const patch = (key: string, body: any) => run(() => api(`${base}/agents/${key}`, { method: 'PATCH', body }), a.reload);
  if (!a.data) return <Loading />;
  return <Section title="Agenti" sub="Deset specijalizovanih agenata. Svaka njihova radnja prolazi kroz isti sistem dozvola; rizične radnje uvek traže vaše odobrenje bez obzira na nivo samostalnosti.">
    <div className="grid2">{a.data.map((x) => { const s = x.settings ?? {}; return <div key={x.key} className="card">
      <div className="row" style={{ justifyContent: 'space-between' }}><h2 style={{ margin: 0 }}>{x.name}</h2><label className="row small"><input type="checkbox" checked={!!s.enabled} onChange={(e) => (e.target.checked || confirm('Isključivanje otkazuje sve zahteve ovog agenta koji čekaju odobrenje. Nastaviti?')) && patch(x.key, { enabled: e.target.checked })} />{s.enabled ? 'uključen' : 'isključen'}</label></div>
      <p className="small">{x.purpose}</p>
      <label className="f">Nivo samostalnosti<select value={s.autonomy} disabled={!s.enabled} onChange={(e) => patch(x.key, { autonomy: e.target.value })}>{ORDER.map((o) => <option key={o} value={o} disabled={ORDER.indexOf(o) > ORDER.indexOf(x.maxAutonomy)}>{AUT[o]}</option>)}</select></label>
      <details><summary className="small">Dozvoljene radnje ({(s.allowed_actions ?? x.actions).length}/{x.actions.length})</summary>{x.actionsSr.map((ac: any) => <label key={ac.key} className="small row"><input type="checkbox" checked={!s.allowed_actions || s.allowed_actions.includes(ac.key)}
        onChange={(e) => { const cur: string[] = s.allowed_actions ?? x.actions; patch(x.key, { allowedActions: e.target.checked ? [...new Set([...cur, ac.key])] : cur.filter((k) => k !== ac.key) }); }} />{ac.sr} <Pill s={ac.risk}>{ac.risk}</Pill></label>)}</details>
      <details><summary className="small">Pristup podacima i rizici</summary><p className="small">Pristup: {x.dataAccess.join(', ')}</p><ul className="small">{x.riskNotes.map((r: string) => <li key={r}>{r}</li>)}</ul></details>
      <p className="small muted">Radnji: {x.activity.total ?? 0} · čeka: {x.activity.pending ?? 0} · odbijeno: {x.activity.denied ?? 0}{x.activity.last_at && ` · poslednja ${dt(x.activity.last_at)}`}</p>
      <button className="btn sec sm" onClick={() => setHist(hist === x.key ? null : x.key)}>{hist === x.key ? 'Sakrij istoriju' : 'Istorija'}</button>
      {hist === x.key && (!h.data ? <Loading /> : <table className="small"><tbody>{h.data.slice(0, 20).map((r) => <tr key={r.id}><td>{dt(r.created_at)}</td><td>{r.action_type}</td><td><Pill s={r.status}>{STATUS_SR[r.status] ?? r.status}</Pill></td><td>{r.result?.summary ?? r.error ?? ''}</td></tr>)}</tbody></table>)}
    </div>; })}</div></Section>;
}
