import { Link } from 'react-router-dom';
import { money } from '../api';
import { useBiz } from '../ctx';
import { useApi, Loading, ErrorBox, Section, Pill } from '../ui';

export function Dashboard() {
  const { base, biz } = useBiz();
  const { data: o, error } = useApi<any>(`${base}/reports/overview`);
  const p = (s: string) => `/b/${biz.id}/${s}`;
  if (error) return <ErrorBox error={error} />;
  if (!o) return <Loading />;
  const max = Math.max(1, ...o.revenue.daily.map((d: any) => Number(d.revenue)));
  return <Section title="Kontrolna tabla" sub={biz.name}>
    <div className="grid">
      <div className="card kpi"><div className="l">Prihod (7 dana)</div><div className="v">{money(o.revenue.last7Minor)}</div><div className="small muted">30 dana: {money(o.revenue.last30Minor)} · {o.revenue.orders30} narudžbina</div></div>
      <Link className="card kpi" to={p('odobrenja')} style={{ textDecoration: 'none', color: 'inherit' }}><div className="l">Čeka vaše odobrenje</div><div className="v">{o.approvalsPending}</div><div className="small muted">radnje agenata koje traže odluku</div></Link>
      <Link className="card kpi" to={p('inbox')} style={{ textDecoration: 'none', color: 'inherit' }}><div className="l">Kupci čekaju odgovor</div><div className="v">{o.inbox.waiting_owner}</div><div className="small muted">otvoreno razgovora: {o.inbox.open}</div></Link>
      <div className="card kpi"><div className="l">Kupci</div><div className="v">{o.customers.total}</div><div className="small muted">novih (30 dana): {o.customers.new30}</div></div>
    </div>
    <div className="grid2" style={{ marginTop: 14 }}>
      <div className="card"><h2>Prihod po danima (14 dana)</h2>
        <div className="bars" role="img" aria-label="Grafikon prihoda po danima">{o.revenue.daily.map((d: any) => <div key={d.day} title={`${d.day}: ${money(d.revenue)} (${d.orders})`} style={{ height: `${(Number(d.revenue) / max) * 100}%` }} />)}</div>
        <div className="row small muted" style={{ justifyContent: 'space-between' }}><span>{o.revenue.daily[0]?.day}</span><span>{o.revenue.daily.at(-1)?.day}</span></div>
        <div className="tw" style={{ marginTop: 8 }}><table><caption className="sr">Prihod po danima</caption><tbody>{o.revenue.daily.filter((d: any) => Number(d.revenue) > 0).map((d: any) => <tr key={d.day}><td>{d.day}</td><td>{money(d.revenue)}</td><td>{d.orders} nar.</td></tr>)}</tbody></table></div>
      </div>
      <div className="card"><h2>Pažnja</h2>
        {o.emergencyStop && <p className="notice err">Hitno zaustavljanje je aktivno.</p>}
        {o.lowStock.length > 0 && <p className="notice warn">Niske zalihe: {o.lowStock.map((x: any) => `${x.name} (${x.on_hand - x.reserved})`).join(', ')}</p>}
        {o.messages.failed > 0 && <p className="notice err">Neisporučenih poruka: {o.messages.failed}</p>}
        {o.brain.unverified > 0 && <p className="notice">U Business Brain-u čeka potvrdu {o.brain.unverified} predloženih činjenica. <Link to={p('brain')}>Pregledaj</Link></p>}
        {o.automations.proposed > 0 && <p className="notice">Predložene automatizacije (neaktivne): {o.automations.proposed}. <Link to={p('automatizacije')}>Pogledaj</Link></p>}
        <h3 style={{ marginTop: 12 }}>Otvoreni zadaci</h3>
        {o.tasks.length ? <ul>{o.tasks.map((t: any) => <li key={t.kind + t.severity}><Pill s={t.severity}>{t.kind}</Pill> {t.n}</li>)}</ul> : <p className="muted">Nema otvorenih zadataka.</p>}
      </div>
    </div>
    <div className="grid2" style={{ marginTop: 14 }}>
      <div className="card"><h2>Narudžbine po statusu</h2>{o.ordersByStatus.length ? <table><tbody>{o.ordersByStatus.map((s: any) => <tr key={s.status}><td><Pill s={s.status} /></td><td>{s.n}</td></tr>)}</tbody></table> : <p className="muted">Još nema narudžbina.</p>}
        <h3 style={{ marginTop: 12 }}>Najprodavanije</h3>{o.topProducts.length ? <table><tbody>{o.topProducts.map((t: any) => <tr key={t.name}><td>{t.name}</td><td>{t.qty} kom</td><td>{money(t.revenue)}</td></tr>)}</tbody></table> : <p className="muted">—</p>}</div>
      <div className="card"><h2>Sajtovi i agenti</h2>
        {o.sites.map((s: any) => <p key={s.id}>{s.name}: {s.published ? <Pill s="succeeded">objavljen lokalno</Pill> : <Pill s="pending">nacrt</Pill>}</p>)}
        {!o.sites.length && <p className="muted">Nema sajta. <Link to={p('sajt')}>Napravi sajt</Link></p>}
        <h3>Aktivnost agenata (7 dana)</h3>{o.agentActivity.length ? <table><tbody>{o.agentActivity.map((a: any, i: number) => <tr key={i}><td>{a.agent}</td><td><Pill s={a.status} /></td><td>{a.n}</td></tr>)}</tbody></table> : <p className="muted">—</p>}
        <p className="small muted">Poruke (7 dana): {o.messages.inbound7} primljeno, {o.messages.outbound7} poslato, {o.messages.blocked} blokirano pravilima.</p></div>
    </div>
  </Section>;
}
