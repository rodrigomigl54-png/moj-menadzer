import { useState, type FormEvent } from 'react';
import { api, dt } from '../api';
import { useBiz } from '../ctx';
import { useApi, useAction, Loading, Section, Pill } from '../ui';

const ST: Record<string, string> = { local: 'lokalno (radi)', simulated: 'SIMULATOR', documented_only: 'samo dokumentovano' };
export function Integrations() {
  const { base } = useBiz(); const list = useApi<any[]>(`${base}/integrations`); const { run, busy } = useAction(); const [sim, setSim] = useState(false);
  if (!list.data) return <Loading />;
  return <Section title="Integracije" sub="Nijedan stvarni nalog nije povezan. Kanali rade kao lokalni simulatori sa potpisanim webhook-ovima; nijedna stvarna poruka se ne šalje." actions={<button className="btn" onClick={() => setSim(!sim)}>{sim ? 'Zatvori simulator' : 'Simuliraj dolaznu poruku'}</button>}>
    {sim && <SimForm integrations={list.data} done={list.reload} />}
    <div className="grid2">{list.data.map((c) => { const i = c.integration; return <div key={c.key} className="card">
      <div className="row" style={{ justifyContent: 'space-between' }}><h2 style={{ margin: 0 }}>{c.name}</h2><Pill s={c.status === 'local' ? 'active_local' : c.status === 'simulated' ? 'connected_simulated' : 'disabled'}>{ST[c.status]}</Pill></div>
      <p className="small"><strong>Cena:</strong> {c.pricing}</p><p className="small"><strong>Autentifikacija:</strong> {c.auth}</p>
      {c.requirements.length > 0 && <details><summary className="small">Šta je potrebno za stvarno povezivanje</summary><ul className="small">{c.requirements.map((r: string) => <li key={r}>{r}</li>)}</ul></details>}
      <details><summary className="small">Mogućnosti</summary><ul className="small">{c.capabilities.map((x: any) => <li key={x.key}>{x.direction === 'read' ? '⇣' : '⇡'} {x.sr} {!x.availableInMvp && <em>(nije u MVP-u)</em>}</li>)}</ul></details>
      <ul className="small muted">{c.limitations.map((l: string) => <li key={l}>{l}</li>)}</ul>
      {i && <><div className="row"><label className="row small"><input type="checkbox" checked={i.enabled} onChange={(e) => run(() => api(`${base}/integrations/${c.key}`, { method: 'PATCH', body: { enabled: e.target.checked } }), list.reload)} /> uključeno</label>
        <Pill s={i.status} />{c.status === 'simulated' && <label className="row small"><input type="checkbox" checked={!!i.sim_config?.offline} onChange={(e) => run(() => api(`${base}/integrations/${c.key}`, { method: 'PATCH', body: { simConfig: { offline: e.target.checked } } }), list.reload)} /> simuliraj prekid</label>}
        {c.status === 'simulated' && <button className="btn sec sm" onClick={() => run(() => api(`${base}/integrations/${c.key}`, { method: 'PATCH', body: { simConfig: { failNext: 2 } } }), list.reload)}>Sledeća 2 slanja neuspešna</button>}
        <button className="btn sec sm" disabled={busy} onClick={() => run(() => api(`${base}/integrations/${c.key}/health`, { body: {} }), list.reload)}>Proveri</button></div>
        {i.health?.checkedAt && <p className="small">Provera {dt(i.health.checkedAt)}: {i.health.ok ? '✓ u redu' : '✗ nedostupno'} — {i.health.note}</p>}
        {c.webhookPath && <p className="small muted">Webhook (lokalni): <code>{c.webhookPath}</code></p>}</>}
      {c.stats.length > 0 && <p className="small">Poruke: {c.stats.map((s: any) => `${s.channel}: ⇣${s.inbound} ⇡${s.outbound}${s.failed ? ` ✗${s.failed}` : ''}`).join(' · ')}</p>}
      {c.key === 'shopify' && i?.enabled && <button className="btn sec sm" onClick={() => run(() => api(`${base}/integrations/shopify/import`, { body: {} }), list.reload)}>Uvezi sintetičke proizvode</button>}
    </div>; })}</div></Section>;
}

function SimForm({ integrations, done }: { integrations: any[]; done: () => void }) {
  const { base } = useBiz(); const { run, busy } = useAction();
  const channels = integrations.filter((c) => c.integration?.enabled && c.status !== 'documented_only').flatMap((c) => c.channels ?? [c.key]).filter((ch: string) => ['whatsapp', 'instagram', 'facebook', 'tiktok', 'email', 'web_chat', 'web_form'].includes(ch));
  const send = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.currentTarget)) as any; const form = e.currentTarget;
    run(() => api(`${base}/simulator/inbound`, { body: { channel: f.channel, fromId: f.from, name: f.name || 'Test Kupac', email: f.email || undefined, text: f.text } }), () => { form.reset(); done(); }); };
  return <form className="card" onSubmit={send} style={{ display: 'grid', gap: 8, marginBottom: 12 }}><h2>Simulator dolazne poruke</h2>
    <p className="small muted">Poruka se potpisuje (HMAC) i šalje na pravu webhook putanju aplikacije — isti tok kao stvarni kanal. Koristite samo izmišljene podatke.</p>
    <div className="row"><label className="f">Kanal<select name="channel">{[...new Set(channels)].map((c) => <option key={c}>{c}</option>)}</select></label><label className="f">Pošiljalac (ID)<input name="from" required defaultValue={`sim-${Math.floor(Math.random() * 9000 + 1000)}`} /></label><label className="f">Ime<input name="name" placeholder="Test Kupac" /></label><label className="f">Email (opciono)<input name="email" type="email" /></label></div>
    <label className="f">Tekst<textarea name="text" required rows={2} placeholder="npr. Koliko košta šišanje? ili STOP" /></label><button className="btn" disabled={busy}>Pošalji u inbox</button></form>;
}
