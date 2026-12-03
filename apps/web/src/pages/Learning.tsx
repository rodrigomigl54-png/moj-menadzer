import { api, dt } from '../api';
import { useBiz } from '../ctx';
import { useApi, useAction, Loading, Empty, Section, Pill } from '../ui';

const ST: Record<string, string> = { observation: 'zapažanje', candidate: 'kandidat', validated: 'potvrđeno', rejected: 'odbijeno', expired: 'isteklo' };
export function Learning() {
  const { base } = useBiz(); const l = useApi<any>(`${base}/learning`); const { run, busy } = useAction();
  if (!l.data) return <Loading />;
  return <Section title="Memorija učenja" sub="Sistem beleži ishode i predlaže lekcije tek kada ima dovoljno podataka (najmanje 30 pokušaja i statistički značajna razlika). Lekcija postaje pravilo samo uz vašu potvrdu." actions={<button className="btn" disabled={busy} onClick={() => run(() => api(`${base}/learning/analyze`, { body: {} }), l.reload)}>Analiziraj sada</button>}>
    {!l.data.lessons.length ? <Empty>Još nema lekcija.</Empty> : l.data.lessons.map((x: any) => <div key={x.id} className="card" style={{ marginBottom: 10 }}>
      <div className="row" style={{ justifyContent: 'space-between' }}><h2 style={{ margin: 0 }}>{x.title}</h2><span className="row"><Pill s={x.status}>{ST[x.status]}</Pill><Pill s={x.confidence}>pouzdanost: {x.confidence}</Pill>{x.evidence?.simulated && <Pill s="warning">simulirani podaci</Pill>}</span></div>
      <p className="small"><strong>Radnja:</strong> {x.action} · <strong>Kontekst:</strong> {x.context}</p><p className="small"><strong>Ishod:</strong> {x.outcome}</p><p><strong>Preporuka:</strong> {x.recommendation}</p>
      <details><summary className="small">Dokazi</summary><pre className="small" style={{ whiteSpace: 'pre-wrap' }}>{JSON.stringify(x.evidence, null, 2)}</pre></details>
      <p className="small muted">Ponovna provera: {dt(x.review_at)}</p>
      {['candidate', 'observation'].includes(x.status) && <div className="row"><button className="btn sm" disabled={x.status === 'observation'} title={x.status === 'observation' ? 'Nedovoljno dokaza za potvrdu' : ''} onClick={() => run(() => api(`${base}/learning/lessons/${x.id}`, { body: { status: 'validated' } }), l.reload)}>Potvrdi</button>
        <button className="btn sec sm" onClick={() => run(() => api(`${base}/learning/lessons/${x.id}`, { body: { status: 'rejected' } }), l.reload)}>Odbij</button></div>}
      {x.status === 'validated' && <button className="btn sec sm" onClick={() => run(() => api(`${base}/learning/lessons/${x.id}`, { body: { status: 'expired' } }), l.reload)}>Povuci</button>}</div>)}
    <div className="card tw"><h2>Poslednji zabeleženi ishodi</h2>{!l.data.outcomes.length ? <Empty>Nema ishoda.</Empty> : <table><thead><tr><th>Vreme</th><th>Predmet</th><th>Metrika</th><th>Uspeh / pokušaji</th><th>Period</th><th>Izvor</th></tr></thead><tbody>
      {l.data.outcomes.slice(0, 30).map((o: any) => <tr key={o.id}><td>{dt(o.observed_at)}</td><td>{o.subject_type} {o.context?.variant && `(${o.context.variant})`}</td><td>{o.metric}</td><td>{o.successes} / {o.trials}</td><td>{o.period}</td><td>{o.simulated ? <Pill s="warning">simulirano</Pill> : 'stvarno'}</td></tr>)}</tbody></table>}</div>
  </Section>;
}
