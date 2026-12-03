import type { FormEvent } from 'react';
import { api, dt, parseMoney } from '../api';
import { useBiz } from '../ctx';
import { useApi, useAction, Loading, Empty, Section, Pill } from '../ui';

export function Marketing() {
  const { base } = useBiz(); const m = useApi<any>(`${base}/marketing`); const { run, busy } = useAction();
  const plan = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.currentTarget)) as any; const form = e.currentTarget;
    run(() => api(`${base}/marketing/campaigns`, { body: { name: f.name, goal: f.goal, channel: f.channel, audience: f.audience, content: f.content, budgetMinor: f.budget ? parseMoney(f.budget) : 0 } }), () => { form.reset(); m.reload(); }); };
  const draft = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.currentTarget)) as any; const form = e.currentTarget;
    run(() => api(`${base}/social/drafts`, { body: { platform: f.platform, topic: f.topic } }), () => { form.reset(); m.reload(); }); };
  if (!m.data) return <Loading />;
  return <Section title="Marketing i društvene mreže" sub={m.data.notice}>
    <div className="grid2">
      <div className="card"><h2>Nacrti objava</h2>
        <form onSubmit={draft} className="row" style={{ alignItems: 'end' }}><label className="f">Mreža<select name="platform"><option>instagram</option><option>facebook</option><option>tiktok</option></select></label><label className="f" style={{ flex: 1 }}>Tema<input name="topic" required minLength={3} placeholder="npr. nova jesenja ponuda" /></label><button className="btn" disabled={busy}>Napravi nacrt</button></form>
        {!m.data.posts.length ? <Empty>Nema objava.</Empty> : m.data.posts.map((p: any) => <div key={p.id} className="card" style={{ marginTop: 8 }}>
          <div className="row" style={{ justifyContent: 'space-between' }}><strong>{p.platform}</strong><Pill s={p.status} /></div><p style={{ whiteSpace: 'pre-wrap' }}>{p.content}</p>
          <p className="small muted">{dt(p.created_at)} · {p.created_by}{p.external_id && ` · ${p.external_id}`}</p>
          {p.status === 'draft' && <button className="btn sm" onClick={() => run(() => api(`${base}/social/posts/${p.id}/publish`, { body: {} }), m.reload)}>Predloži objavu (simulacija)</button>}</div>)}</div>
      <div className="card"><h2>Kampanje</h2>
        <form onSubmit={plan} style={{ display: 'grid', gap: 6 }}><label className="f">Naziv<input name="name" required /></label><label className="f">Cilj<input name="goal" required minLength={3} /></label>
          <div className="row"><label className="f">Kanal<select name="channel"><option>email</option><option>instagram</option><option>facebook</option><option>tiktok</option><option>whatsapp</option></select></label><label className="f">Budžet (RSD)<input name="budget" defaultValue="0" style={{ width: 110 }} /></label></div>
          <label className="f">Publika<input name="audience" /></label><label className="f">Poruka<textarea name="content" rows={2} /></label><button className="btn" disabled={busy}>Isplaniraj</button></form>
        <table style={{ marginTop: 10 }}><tbody>{m.data.campaigns.map((c: any) => <tr key={c.id}><td><strong>{c.name}</strong><div className="small muted">{c.goal}</div></td><td>{c.channel}</td><td><Pill s={c.status} /></td>
          <td>{c.status === 'planned' && <button className="btn sec sm" onClick={() => run(() => api(`${base}/marketing/campaigns/${c.id}/launch`, { body: {} }), m.reload)}>Simuliraj</button>}</td></tr>)}</tbody></table>
        <p className="small muted">Kampanje sa budžetom većim od 0 se ne pokreću. Simulacija daje sintetičke A/B rezultate označene kao simulirane.</p></div>
    </div></Section>;
}
