import { useState } from 'react';
import { api, dt } from '../api';
import { useBiz } from '../ctx';
import { useApi, useAction, Loading, Empty, Section, Pill, STATUS_SR } from '../ui';

export function Approvals() {
  const { base, refresh } = useBiz();
  const ap = useApi<any[]>(`${base}/approvals`);
  const [taskStatus, setTaskStatus] = useState('open');
  const tasks = useApi<any[]>(`${base}/tasks?status=${taskStatus}`);
  const actions = useApi<any[]>(`${base}/actions?limit=40`);
  const { run, busy } = useAction();
  const decide = (id: string, decision: string) => run(() => api(`${base}/approvals/${id}`, { body: { decision } }), () => { ap.reload(); tasks.reload(); actions.reload(); refresh(); });
  return <Section title="Odobrenja i zadaci" sub="Ništa rizično se ne dešava bez vas. Svaki zahtev pokazuje ko ga traži i zašto.">
    <div className="card"><h2>Čeka vaše odobrenje</h2>
      {!ap.data ? <Loading /> : !ap.data.length ? <Empty>Ništa ne čeka odobrenje.</Empty> : ap.data.map((r) =>
        <div key={r.id} className="card" style={{ marginBottom: 10 }}>
          <div className="row" style={{ justifyContent: 'space-between' }}><strong>{r.actionSr}</strong><span className="row"><Pill s={r.risk}>rizik: {r.risk}</Pill>{r.derived_from_untrusted && <Pill s="warn">iz spoljnog sadržaja</Pill>}</span></div>
          <p className="small muted">Traži: {r.agentName ?? r.actor_type} · {dt(r.created_at)} · ističe {dt(r.expires_at)}</p>
          {r.rationale && <p>{r.rationale}</p>}
          <p className="small">Razlog provere: {r.decision?.reasons?.map((x: any) => x.message).join(' ')}</p>
          <details><summary className="small">Parametri</summary><pre className="small" style={{ whiteSpace: 'pre-wrap', overflowX: 'auto' }}>{JSON.stringify(r.params, null, 2)}</pre></details>
          <div className="row"><button className="btn" disabled={busy} onClick={() => decide(r.id, 'approve')}>Odobri</button><button className="btn sec" disabled={busy} onClick={() => decide(r.id, 'reject')}>Odbij</button></div>
        </div>)}
    </div>
    <div className="card" style={{ marginTop: 14 }}><div className="row" style={{ justifyContent: 'space-between' }}><h2>Zadaci, upozorenja i greške</h2>
      <select aria-label="Filter zadataka" value={taskStatus} onChange={(e) => setTaskStatus(e.target.value)}><option value="open">Otvoreni</option><option value="done">Završeni</option><option value="all">Svi</option></select></div>
      {!tasks.data ? <Loading /> : !tasks.data.length ? <Empty>Nema zadataka.</Empty> : <div className="tw"><table><thead><tr><th>Vrsta</th><th>Zadatak</th><th>Vreme</th><th /></tr></thead><tbody>{tasks.data.map((t) =>
        <tr key={t.id}><td><Pill s={t.severity}>{t.kind}</Pill></td><td><strong>{t.title}</strong><div className="small muted">{t.detail}</div></td><td className="small">{dt(t.created_at)}</td>
          <td>{t.status === 'open' && t.kind !== 'approval' && <button className="btn sec sm" onClick={() => run(() => api(`${base}/tasks/${t.id}`, { method: 'PATCH', body: { status: 'done' } }), tasks.reload)}>Završeno</button>}</td></tr>)}</tbody></table></div>}
    </div>
    <div className="card" style={{ marginTop: 14 }}><h2>Istorija radnji (poslednjih 40)</h2>
      {!actions.data ? <Loading /> : <div className="tw"><table><thead><tr><th>Radnja</th><th>Ko</th><th>Status</th><th>Rezultat</th><th>Vreme</th></tr></thead><tbody>{actions.data.map((a) =>
        <tr key={a.id}><td>{a.action_type}</td><td className="small">{a.actor_type}:{a.actor_type === 'owner' ? 'vi' : a.actor_id.slice(0, 18)}</td><td><Pill s={a.status}>{STATUS_SR[a.status] ?? a.status}</Pill></td><td className="small">{a.result?.summary ?? a.error ?? ''}</td><td className="small">{dt(a.created_at)}</td></tr>)}</tbody></table></div>}
    </div>
  </Section>;
}
