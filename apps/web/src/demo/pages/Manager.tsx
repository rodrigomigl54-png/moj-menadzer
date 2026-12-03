import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useToast, Pill } from '../../ui';
import { EmptyState, Head, Icon, useConfirm } from '../components';
import { addLog, updateBiz, useBiz } from '../store';
import { AGENTS, AGENT_DEMO_NOTE, AGENT_PHASE, ask, faqFact, visibleRecs, type View } from '../recs';
import type { AgentMode } from '../types';
import { ago, nowIso, uid } from '../util';

const agentName = (k: string) => AGENTS.find((a) => a.key === k)?.name ?? k;
const SEV_SR = { high: 'visok prioritet', medium: 'srednji prioritet', low: 'nizak prioritet' } as const;

export function ManagerPage() {
  const b = useBiz(); const { push } = useToast(); const confirm = useConfirm(); const nav = useNavigate();
  const [qText, setQText] = useState(''); const [answer, setAnswer] = useState<string | null>(null);
  const [showDone, setShowDone] = useState(false);
  const recs = visibleRecs(b); const open = recs.filter((r) => !r.decision); const done = recs.filter((r) => r.decision);
  const decide = (r: View, d: 'accepted' | 'dismissed', extra?: string) => updateBiz((x) => { x.decisions[r.id] = d; addLog(x, `${d === 'accepted' ? 'Odobrena' : 'Odbačena'} preporuka „${r.title}"${extra ? ` — ${extra}` : ''}.`, `Vlasnik (${agentName(r.agent)})`); });
  const accept = async (r: View) => {
    const e = r.effect;
    if (e.kind === 'navigate') { decide(r, 'accepted', 'otvoren modul'); nav(e.to); return; }
    if (!await confirm({ title: 'Odobravate li ovu radnju?', confirm: 'Odobri i izvrši', body: <>
      <p><strong>{e.label}</strong></p><p className="small">Predlaže: {agentName(r.agent)}. {r.reason}</p>
      <div className="notice small"><strong>Permission Engine:</strong> agent je u režimu „Preporučuje" — radnja se izvršava tek posle vaše potvrde. {r.risk}</div></> })) return;
    try {
      updateBiz((x) => {
        if (e.kind === 'restock') { const p = x.products.find((y) => y.id === e.productId); if (!p) throw new Error('Proizvod više ne postoji.'); p.stock = (p.stock ?? 0) + e.amount; }
        if (e.kind === 'deactivate') { const p = x.products.find((y) => y.id === e.productId); if (!p) throw new Error('Proizvod više ne postoji.'); p.active = false; }
        if (e.kind === 'addFaq') x.facts.push(faqFact(e.title, e.text));
        if (e.kind === 'saveVersion') { const n = (x.site.versions.at(-1)?.n ?? 0) + 1; x.site.versions.push({ id: uid(), n, createdAt: nowIso(), note: 'Sačuvano na preporuku Website Builder agenta', doc: structuredClone(x.site.draft!) }); x.site.base = n; }
        x.decisions[r.id] = 'accepted';
        addLog(x, `Odobrena i izvršena radnja: ${e.label} („${r.title}").`, `Vlasnik (${agentName(r.agent)})`);
      });
      push('ok', 'Radnja je izvršena u demo podacima.');
    } catch (x) { push('err', (x as Error).message); }
  };
  const setAgent = (key: string, patch: Partial<{ enabled: boolean; mode: AgentMode }>) => updateBiz((x) => { x.agents[key] = { ...x.agents[key], ...patch }; },
    `${agentName(key)}: ${patch.enabled !== undefined ? (patch.enabled ? 'uključen' : 'isključen') : `režim → ${patch.mode === 'observe' ? 'Posmatra' : 'Preporučuje'}`}.`);
  const submitAsk = (e: FormEvent) => { e.preventDefault(); if (qText.trim()) setAnswer(ask(b, qText)); };
  return <>
    <Head title="AI menadžer i dozvole" sub="Centralni menadžer sa specijalizovanim agentima. U ovoj fazi agenti rade po jasno definisanim pravilima nad demo podacima — NE koriste AI model i ne izvršavaju ništa sami." />
    <div className="stack">
      <div className={`card ${b.stopped ? 'stopcard' : ''}`}>
        <div className="card-h"><h2><Icon n="stop" />Hitno zaustavljanje</h2>{b.stopped ? <Pill s="err">aktivno</Pill> : <Pill s="ok">agenti rade</Pill>}</div>
        <p className="small" style={{ marginTop: 0 }}>{b.stopped ? 'Svi agenti su zaustavljeni: ne daju preporuke, ne pripremaju odgovore i nijedna njihova radnja ne može da se odobri.' : 'Jednim klikom zaustavljate sve agente ovog profila. Dugme je uvek dostupno u levom meniju.'}</p>
        <button className={`btn ${b.stopped ? '' : 'danger'}`} onClick={() => (document.querySelector('[data-testid=estop]') as HTMLButtonElement | null)?.click()}>{b.stopped ? 'Ponovo uključi agente' : 'Hitno zaustavi agente'}</button>
      </div>
      <div className="grid2">
        <div className="card">
          <div className="card-h"><h2><Icon n="spark" />Preporuke agenata</h2><span className="chip">pravila nad demo podacima</span></div>
          {b.stopped ? <EmptyState icon="stop" title="Agenti su zaustavljeni" text="Isključite hitno zaustavljanje da biste ponovo videli preporuke." /> :
            open.length === 0 ? <EmptyState icon="check" title="Nema otvorenih preporuka" text="Agenti nisu pronašli ništa što zahteva vašu pažnju." /> :
              open.map((r) => <div key={r.id} className={`rec ${r.severity}`} data-rec={r.id}>
                <span className="ico"><Icon n={r.severity === 'high' ? 'alert' : 'info'} /></span>
                <div><strong>{r.title}</strong> <span className="tiny muted">· {agentName(r.agent)} · {SEV_SR[r.severity]}</span></div>
                <div className="small muted">{r.reason}</div>
                {r.mode === 'observe' ? <div className="small"><span className="chip">Režim „Posmatra" — samo zapažanje, bez predloga radnje</span></div> :
                  <div className="acts"><button className="btn sm" onClick={() => accept(r)}>{r.effect.label}</button><button className="btn sec sm" onClick={() => { decide(r, 'dismissed'); push('info', 'Preporuka je odbačena.'); }}>Odbaci</button></div>}
              </div>)}
          {done.length > 0 && <div style={{ marginTop: 10 }}><button className="btn ghost sm" onClick={() => setShowDone(!showDone)} aria-expanded={showDone}>{showDone ? 'Sakrij' : 'Prikaži'} rešene ({done.length})</button>
            {showDone && done.map((r) => <div key={r.id} className="list-item small"><div className="body">{r.title} <Pill s={r.decision === 'accepted' ? 'ok' : 'disabled'}>{r.decision === 'accepted' ? 'odobreno' : 'odbačeno'}</Pill></div>
              <button className="btn ghost sm" onClick={() => updateBiz((x) => { delete x.decisions[r.id]; })}>Vrati u otvorene</button></div>)}</div>}
        </div>
        <div className="stack">
          <div className="card">
            <div className="card-h"><h2><Icon n="search" />Pitajte menadžera</h2></div>
            <form className="row" onSubmit={submitAsk}><input value={qText} onChange={(e) => setQText(e.target.value)} placeholder="npr. pregled za danas" aria-label="Pitanje za menadžera" style={{ flex: '1 1 180px' }} maxLength={200} /><button className="btn" type="submit" disabled={!qText.trim()}>Pitaj</button></form>
            <div className="row" style={{ gap: 6, marginTop: 8 }}>{['pregled za danas', 'zalihe', 'poruke', 'radno vreme', 'cene', 'sajt'].map((x) => <button key={x} className="chip link" style={{ cursor: 'pointer' }} onClick={() => { setQText(x); setAnswer(ask(b, x)); }}>{x}</button>)}</div>
            {answer && <div className="answer" style={{ marginTop: 10 }} role="status">{answer}<div className="tiny muted" style={{ marginTop: 6 }}>Odgovor je sastavljen iz demo podataka po pravilima — nije AI model.</div></div>}
          </div>
          <div className="card">
            <div className="card-h"><h2><Icon n="shield" />Permission Engine</h2></div>
            <div className="tw"><table className="small"><thead><tr><th>Režim</th><th>Šta agent sme</th><th>U demo-u</th></tr></thead><tbody>
              <tr><td><strong>Posmatra</strong></td><td>Samo prikazuje zapažanja.</td><td><Pill s="ok">dostupno</Pill></td></tr>
              <tr><td><strong>Preporučuje</strong></td><td>Predlaže radnju; izvršava se tek kada je vi odobrite.</td><td><Pill s="ok">dostupno</Pill></td></tr>
              <tr><td><strong>Autonomno</strong></td><td>Sam izvršava dozvoljene radnje u granicama pravila.</td><td><Pill s="disabled">buduća funkcija</Pill></td></tr>
            </tbody></table></div>
            <p className="small muted" style={{ marginBottom: 0 }}>Bez obzira na režim, slanje poruka kupcima, cene, objava sajta i sve što košta uvek traže vaše odobrenje (pravilo projekta).</p>
          </div>
        </div>
      </div>
      <div className="card">
        <div className="card-h"><h2><Icon n="layers" />Specijalizovani agenti</h2><span className="small muted">Centralni menadžer koordinira {AGENTS.length - 1} agenata</span></div>
        <div className="grid">{AGENTS.map((a) => {
          const phase = AGENT_PHASE[a.key]; const cfg = b.agents[a.key];
          return <div key={a.key} className="card flat agent" data-agent={a.key}>
            <div className="ah"><h3>{a.name}</h3>{phase === 'active' ? (cfg?.enabled ? <Pill s="ok">aktivan</Pill> : <Pill s="disabled">isključen</Pill>) : phase === 'core' ? <Pill s="info">koordinator</Pill> : <Pill s="disabled">sledeća faza</Pill>}</div>
            <p className="small muted" style={{ margin: 0 }}>{a.purpose}</p>
            {phase === 'active' && cfg && <>
              <p className="small" style={{ margin: 0 }}><strong>U demo-u:</strong> {AGENT_DEMO_NOTE[a.key]}</p>
              <div className="row"><label className="check small"><input type="checkbox" checked={cfg.enabled} onChange={(e) => setAgent(a.key, { enabled: e.target.checked })} />Uključen</label>
                <div className="seg" role="radiogroup" aria-label={`Režim: ${a.name}`}>
                  <button role="radio" aria-checked={cfg.mode === 'observe'} disabled={!cfg.enabled} onClick={() => setAgent(a.key, { mode: 'observe' })}>Posmatra</button>
                  <button role="radio" aria-checked={cfg.mode === 'recommend'} disabled={!cfg.enabled || a.maxAutonomy === 'observe'} onClick={() => setAgent(a.key, { mode: 'recommend' })}>Preporučuje</button>
                  <button role="radio" aria-checked={false} disabled title="Buduća funkcija — nije dostupno u ovoj fazi">Autonomno</button></div></div></>}
            {phase === 'core' && <p className="small" style={{ margin: 0 }}><strong>U demo-u:</strong> sastavlja dnevni pregled i odgovara na osnovna pitanja iznad.</p>}
            {phase === 'later' && <p className="small" style={{ margin: 0 }}><strong>Nije aktivan u ovoj fazi.</strong> Videti „Sledeće faze".</p>}
            <details className="small"><summary>Pristup podacima i rizici</summary><p style={{ margin: '6px 0' }}>Podaci: {a.dataAccess.join(', ')}</p><ul style={{ margin: 0, paddingLeft: 18 }}>{a.riskNotes.map((x) => <li key={x}>{x}</li>)}</ul></details>
          </div>;
        })}</div>
      </div>
      <div className="card">
        <div className="card-h"><h2><Icon n="clock" />Dnevnik aktivnosti</h2><span className="small muted">poslednjih {Math.min(30, b.log.length)}</span></div>
        {b.log.slice(0, 30).map((l) => <div className="list-item small" key={l.id}><span className="muted nowrap" style={{ minWidth: 92 }}>{ago(l.at)}</span><div className="body"><strong>{l.actor}:</strong> {l.text}</div></div>)}
      </div>
    </div></>;
}
