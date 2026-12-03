import { useState, type FormEvent } from 'react';
import { api, dt } from '../api';
import { useBiz } from '../ctx';
import { useApi, useAction, Loading, Empty, Section, Pill } from '../ui';

const STATE_SR: Record<string, string> = { proposed: 'predložena (neaktivna)', enabled: 'uključena', disabled: 'isključena', paused: 'pauzirana' };
const ACT_SR: Record<string, string> = { 'message.send': 'Pošalji poruku kupcu', 'task.create': 'Napravi zadatak', 'followup.stale': 'Podsetnik za neodgovorene' };
export function Automations() {
  const { base } = useBiz(); const a = useApi<any>(`${base}/automations`); const { run, busy } = useAction();
  const [actType, setActType] = useState('task.create');
  const create = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.currentTarget)) as any; const form = e.currentTarget;
    const action = actType === 'message.send' ? { type: actType, body: f.body, messageType: f.messageType } : actType === 'followup.stale' ? { type: actType, afterDays: Number(f.afterDays || 2) } : { type: actType, title: f.title };
    run(() => api(`${base}/automations`, { body: { name: f.name, description: f.description ?? '', trigger: { type: f.trigger }, actions: [action] } }), () => { form.reset(); a.reload(); }); };
  if (!a.data) return <Loading />;
  return <Section title="Automatizacije" sub="AI može da predloži automatizaciju, ali je samo vi uključujete. Svaka radnja automatizacije prolazi kroz proveru dozvola i saglasnosti." actions={<button className="btn sec" disabled={busy} onClick={() => run(() => api(`${base}/automations/detect`, { body: {} }), a.reload)}>Pronađi obrasce</button>}>
    <div className="grid2" style={{ gridTemplateColumns: 'minmax(0,1fr) 320px' }}>
      <div>{!a.data.automations.length ? <Empty>Nema automatizacija.</Empty> : a.data.automations.map((x: any) => <div key={x.id} className="card" style={{ marginBottom: 10 }}>
        <div className="row" style={{ justifyContent: 'space-between' }}><h2 style={{ margin: 0 }}>{x.name}</h2><Pill s={x.state === 'enabled' ? 'enabled' : x.state === 'proposed' ? 'proposed' : 'disabled'}>{STATE_SR[x.state]}</Pill></div>
        <p className="small">{x.description}</p>
        <p className="small"><strong>Kada:</strong> {a.data.triggers[x.trigger.type] ?? x.trigger.type} · <strong>Radi:</strong> {x.actions.map((y: any) => ACT_SR[y.type] ?? y.type).join(', ')} · najviše {x.limits?.maxRunsPerDay ?? 50}× dnevno</p>
        {x.rationale && <p className="small muted">Obrazloženje: {x.rationale}</p>}<p className="small muted">Predložio: {x.proposed_by}</p>
        <div className="row">{x.state !== 'enabled' && <button className="btn sm" onClick={() => run(() => api(`${base}/automations/${x.id}/state`, { body: { state: 'enabled' } }), a.reload)}>Uključi</button>}
          {x.state === 'enabled' && <><button className="btn sec sm" onClick={() => run(() => api(`${base}/automations/${x.id}/state`, { body: { state: 'paused' } }), a.reload)}>Pauziraj</button><button className="btn sec sm" onClick={() => run(() => api(`${base}/automations/${x.id}/state`, { body: { state: 'disabled' } }), a.reload)}>Isključi</button></>}
          {x.state !== 'enabled' && <button className="btn danger sm" onClick={() => confirm('Obrisati automatizaciju?') && run(() => api(`${base}/automations/${x.id}`, { method: 'DELETE' }), a.reload)}>Obriši</button>}</div>
        {x.runs?.length > 0 && <details><summary className="small">Poslednja izvršavanja ({x.runs.length})</summary><ul className="small">{x.runs.map((r: any, i: number) => <li key={i}>{dt(r.created_at)} <Pill s={r.status} /> {r.detail}</li>)}</ul></details>}</div>)}</div>
      <form className="card" onSubmit={create} style={{ display: 'grid', gap: 8, alignSelf: 'start' }}><h2>Nova automatizacija</h2>
        <label className="f">Naziv<input name="name" required minLength={2} /></label><label className="f">Opis<input name="description" /></label>
        <label className="f">Okidač<select name="trigger">{Object.entries(a.data.triggers).map(([k, v]) => <option key={k} value={k}>{v as string}</option>)}</select></label>
        <label className="f">Radnja<select value={actType} onChange={(e) => setActType(e.target.value)}>{Object.entries(ACT_SR).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        {actType === 'task.create' && <label className="f">Naslov zadatka<input name="title" required minLength={2} /></label>}
        {actType === 'message.send' && <><label className="f">Tekst poruke<textarea name="body" required rows={2} /></label><label className="f">Vrsta poruke<select name="messageType"><option value="transactional">Transakciona</option><option value="support">Podrška</option><option value="followup">Follow-up</option><option value="promotional">Promotivna (traži saglasnost)</option></select></label></>}
        {actType === 'followup.stale' && <label className="f">Posle koliko dana<input name="afterDays" type="number" min={1} max={30} defaultValue={2} /></label>}
        <button className="btn" disabled={busy}>Predloži</button><p className="small muted">Nova automatizacija je neaktivna dok je ne uključite.</p></form>
    </div></Section>;
}
