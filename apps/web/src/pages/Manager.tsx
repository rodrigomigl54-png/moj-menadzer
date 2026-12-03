import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useBiz } from '../ctx';
import { useApi, useToast, Section, Pill, STATUS_SR } from '../ui';
import { sectionPath } from '../App';

const EXAMPLES = ['kako ide posao?', 'šta čeka moje odobrenje?', 'napravi sajt za prodavnicu', 'promeni boju sajta u zelenu', 'dodaj proizvod "Poklon vaučer" cena 2000', 'predloži automatizacije', 'napravi objavu za instagram o novoj ponudi'];

export function Manager() {
  const { base, biz } = useBiz(); const { push } = useToast();
  const { data, setData } = useApi<any[]>(`${base}/manager/messages`);
  const [text, setText] = useState(''); const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [data]);
  const send = async (t: string) => {
    if (!t.trim()) return; setBusy(true); setText('');
    setData([...(data ?? []), { role: 'owner', content: t }]);
    try { const r = await api<any>(`${base}/manager/chat`, { body: { text: t } }); setData((d) => [...(d ?? []), { role: 'assistant', content: r.text, meta: { ...r, actions: r.actions.map((a: any) => ({ status: a.status, summary: a.summary })) } }]); }
    catch (e) { push('err', (e as Error).message); } finally { setBusy(false); }
  };
  return <Section title="AI menadžer" sub={<>Centralni menadžer razume zahteve i delegira ih agentima. <Pill s="warn">Lokalni deterministički režim — nije jezički model</Pill></>}>
    <div className="card">
      <div className="chat" aria-live="polite">{(data ?? []).length === 0 && <p className="muted">Pitajte nešto ili izaberite primer ispod.</p>}
        {(data ?? []).map((m, i) => <div key={i} className={`msg ${m.role === 'owner' ? 'me' : 'ai'}`}>{m.content}
          {m.meta?.delegatedTo && <div className="small muted" style={{ marginTop: 4 }}>Agent: {m.meta.delegatedTo}</div>}
          {m.meta?.actions?.map((a: any, j: number) => <div key={j} className="small" style={{ marginTop: 4 }}><Pill s={a.status}>{STATUS_SR[a.status] ?? a.status}</Pill></div>)}
          {m.meta?.links?.map((l: any) => <div key={l.section}><Link className="small" to={`/b/${biz.id}/${sectionPath(l.section)}`}>→ {l.label}</Link></div>)}</div>)}
        <div ref={end} /></div>
      <form className="row" style={{ marginTop: 10 }} onSubmit={(e: FormEvent) => { e.preventDefault(); send(text); }}>
        <label className="sr" htmlFor="mgr">Poruka menadžeru</label>
        <input id="mgr" value={text} onChange={(e) => setText(e.target.value)} placeholder="Npr. kako ide posao?" style={{ flex: 1, minWidth: 200 }} maxLength={2000} />
        <button className="btn" disabled={busy}>{busy ? 'Radim…' : 'Pošalji'}</button></form>
      <div className="row" style={{ marginTop: 10 }}>{EXAMPLES.map((x) => <button key={x} className="btn sec sm" onClick={() => send(x)} disabled={busy}>{x}</button>)}</div>
    </div>
    <p className="small muted">Svaka radnja koju menadžer pokrene prolazi kroz proveru dozvola; rizične radnje čekaju u „Odobrenja i zadaci”. Jezički model nije dostupan u ovom okruženju — razumevanje je zasnovano na pravilima i može propustiti složene zahteve.</p>
  </Section>;
}
