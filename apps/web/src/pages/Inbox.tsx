import { useState, type FormEvent } from 'react';
import { api, dt } from '../api';
import { useBiz } from '../ctx';
import { useApi, useAction, Loading, Empty, Section, Pill, STATUS_SR } from '../ui';

const CH: Record<string, string> = { web_chat: 'Chat na sajtu', web_form: 'Forma na sajtu', web_voice: 'Glas na sajtu', whatsapp: 'WhatsApp (sim.)', instagram: 'Instagram (sim.)', facebook: 'Facebook (sim.)', tiktok: 'TikTok (sim.)', email: 'Email (sim.)' };
export function Inbox() {
  const { base, refresh } = useBiz();
  const [status, setStatus] = useState('all'); const [sel, setSel] = useState<string | null>(null);
  const list = useApi<any[]>(`${base}/inbox?status=${status}`);
  const conv = useApi<any>(sel ? `${base}/inbox/${sel}` : null);
  const types = useApi<any[]>(`${base}/message-types`);
  const { run, busy } = useAction();
  const reload = () => { list.reload(); conv.reload(); refresh(); };
  const reply = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const f = new FormData(e.currentTarget); const form = e.currentTarget;
    run(() => api(`${base}/inbox/${sel}/reply`, { body: { body: f.get('body'), messageType: f.get('messageType'), template: f.get('template') === 'on' } }), () => { form.reset(); reload(); }); };
  return <Section title="Inbox" sub="Sve poruke na jednom mestu. Spoljni kanali su SIMULATORI — nijedna stvarna poruka se ne šalje.">
    <div className="split">
      <div className="card" style={{ padding: 0 }}>
        <div style={{ padding: 10 }}><label className="sr" htmlFor="inf">Filter</label><select id="inf" value={status} onChange={(e) => setStatus(e.target.value)}><option value="all">Svi razgovori</option><option value="waiting_owner">Čekaju mene</option><option value="open">Otvoreni</option><option value="waiting_customer">Čekaju kupca</option><option value="closed">Zatvoreni</option></select></div>
        <div className="list">{!list.data ? <Loading /> : !list.data.length ? <p className="muted" style={{ padding: 10 }}>Nema razgovora.</p> : list.data.map((c) =>
          <button key={c.id} className={`item ${sel === c.id ? 'sel' : ''}`} onClick={() => setSel(c.id)} aria-current={sel === c.id}>
            <div className="row" style={{ justifyContent: 'space-between' }}><strong>{c.customer_name ?? 'Nepoznat'}</strong><span className="small muted">{dt(c.last_message_at)}</span></div>
            <div className="small muted">{CH[c.channel] ?? c.channel} · <Pill s={c.status} />{c.pending_replies > 0 && <> · <Pill s="needs_approval">{c.pending_replies} odgovor čeka</Pill></>}</div>
            <div className="small" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.last_body}</div></button>)}</div>
      </div>
      <div className="card">{!sel ? <Empty>Izaberite razgovor.</Empty> : !conv.data ? <Loading /> : <>
        <div className="row" style={{ justifyContent: 'space-between' }}><div><h2>{conv.data.customer_name}</h2><p className="small muted">{CH[conv.data.channel]} · <Pill s={conv.data.status} /></p></div>
          <div className="row"><button className="btn sec sm" onClick={() => run(() => api(`${base}/inbox/${sel}`, { method: 'PATCH', body: { aiPaused: !conv.data.ai_paused } }), reload)}>{conv.data.ai_paused ? 'Uključi AI odgovore' : 'Pauziraj AI (preuzimam)'}</button>
            <button className="btn sec sm" onClick={() => run(() => api(`${base}/inbox/${sel}`, { method: 'PATCH', body: { status: 'closed' } }), reload)}>Zatvori</button></div></div>
        <div className="chat" aria-live="polite">{conv.data.messages.map((m: any) => <div key={m.id} className={`msg ${m.direction === 'inbound' ? 'ai' : 'me'}`}>{m.body}
          <div className="small" style={{ opacity: .8, marginTop: 4 }}>{m.author} · {m.message_type} · {m.delivery_status}{m.error ? ` — ${m.error}` : ''} · {dt(m.created_at)}</div></div>)}</div>
        {conv.data.pending.map((p: any) => <div key={p.id} className="notice warn" style={{ marginTop: 10 }}><strong>Predlog odgovora čeka odobrenje:</strong> „{p.params.body}”<div className="small">{p.decision?.reasons?.map((r: any) => r.message).join(' ')}</div>
          <div className="row" style={{ marginTop: 6 }}><button className="btn sm" disabled={busy} onClick={() => run(() => api(`${base}/approvals/${p.id}`, { body: { decision: 'approve' } }), reload)}>Odobri i pošalji</button><button className="btn sec sm" disabled={busy} onClick={() => run(() => api(`${base}/approvals/${p.id}`, { body: { decision: 'reject' } }), reload)}>Odbij</button></div></div>)}
        <form onSubmit={reply} style={{ display: 'grid', gap: 8, marginTop: 12 }}>
          <label className="f">Vaš odgovor<textarea name="body" required maxLength={4000} rows={3} /></label>
          <div className="row"><label className="f">Vrsta poruke<select name="messageType">{types.data?.map((t) => <option key={t.key} value={t.key}>{t.sr}</option>)}</select></label>
            {conv.data.channel === 'whatsapp' && <label className="row small"><input type="checkbox" name="template" /> Šablonska poruka (van 24h prozora)</label>}
            <button className="btn" disabled={busy}>Pošalji</button></div>
          <p className="small muted">Pravila saglasnosti važe i za vas: promotivne poruke idu samo kupcima koji su dali saglasnost.</p>
        </form>
        <details style={{ marginTop: 8 }}><summary className="small">Saglasnosti kupca</summary>{conv.data.consents.length ? <ul className="small">{conv.data.consents.map((c: any, i: number) => <li key={i}>{c.purpose} / {c.channel}: <Pill s={c.state === 'granted' ? 'succeeded' : 'denied'}>{c.state}</Pill> ({dt(c.recorded_at)})</li>)}</ul> : <p className="small muted">Nema zabeleženih saglasnosti.</p>}</details>
      </>}</div>
    </div>
  </Section>;
}
export { STATUS_SR };
