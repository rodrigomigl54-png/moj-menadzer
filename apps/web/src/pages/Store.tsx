import { useState, type FormEvent } from 'react';
import { api, dt, money, parseMoney } from '../api';
import { useBiz } from '../ctx';
import { useApi, useAction, Loading, Empty, Section, Pill } from '../ui';

const KIND: Record<string, string> = { physical: 'Fizički', digital: 'Digitalni', service: 'Usluga' };
export function Store() {
  const [tab, setTab] = useState('products');
  return <Section title="Prodavnica" sub="Katalog, zalihe, narudžbine i dostava. Plaćanje karticom je SIMULACIJA — podaci kartice se nikada ne unose niti čuvaju.">
    <div className="tabs" role="tablist">{[['products', 'Proizvodi'], ['orders', 'Narudžbine'], ['shipping', 'Dostava']].map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>
    {tab === 'products' && <Products />}{tab === 'orders' && <Orders />}{tab === 'shipping' && <Shipping />}
  </Section>;
}

function Products() {
  const { base } = useBiz();
  const p = useApi<any>(`${base}/products`);
  const { run, busy } = useAction();
  const [kind, setKind] = useState('physical'); const [edit, setEdit] = useState<any>(null);
  const save = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.currentTarget)) as any; const form = e.currentTarget;
    const body: any = { kind, name: f.name, description: f.description ?? '', priceMinor: parseMoney(f.price), categoryId: f.categoryId || null, status: f.status ?? 'active' };
    if (kind === 'digital' && f.digitalContent) body.digitalContent = f.digitalContent;
    if (kind === 'physical') { body.weightGrams = f.weight ? Number(f.weight) : null; if (!edit) body.initialStock = Number(f.stock || 0); }
    run(() => edit ? api(`${base}/products/${edit.id}`, { method: 'PUT', body }) : api(`${base}/products`, { body }), () => { form.reset(); setEdit(null); p.reload(); }); };
  const adjust = (id: string) => { const d = prompt('Promena zaliha (npr. 5 ili -2):'); if (!d) return; const reason = prompt('Razlog:') || 'Ručna korekcija'; run(() => api(`${base}/products/${id}/inventory`, { body: { delta: Number(d), reason } }), p.reload); };
  if (!p.data) return <Loading />;
  return <div className="grid2" style={{ gridTemplateColumns: 'minmax(0,1fr) 340px' }}>
    <div className="card tw">{!p.data.products.length ? <Empty>Nema proizvoda.</Empty> : <table><thead><tr><th>Proizvod</th><th>Vrsta</th><th>Cena</th><th>Zalihe</th><th>Status</th><th /></tr></thead><tbody>{p.data.products.map((x: any) =>
      <tr key={x.id}><td><strong>{x.name}</strong><div className="small muted">{x.category_name ?? ''}</div></td><td>{KIND[x.kind]}</td><td>{money(x.price_minor, x.currency)}</td>
        <td>{x.kind === 'physical' ? <>{x.on_hand - x.reserved} <span className="small muted">({x.on_hand} / rez. {x.reserved})</span> {x.on_hand - x.reserved <= 3 && <Pill s="warning">nisko</Pill>}</> : '—'}</td><td><Pill s={x.status} /></td>
        <td className="row">{x.kind === 'physical' && <button className="btn sec sm" onClick={() => adjust(x.id)}>Zalihe</button>}<button className="btn sec sm" onClick={() => { setEdit(x); setKind(x.kind); }}>Izmeni</button></td></tr>)}</tbody></table>}</div>
    <form key={edit?.id ?? 'new'} className="card" onSubmit={save} style={{ display: 'grid', gap: 8 }}><h2>{edit ? 'Izmena proizvoda' : 'Novi proizvod'}</h2>
      <label className="f">Vrsta<select value={kind} onChange={(e) => setKind(e.target.value)} disabled={!!edit}>{Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <label className="f">Naziv<input name="name" defaultValue={edit?.name} required maxLength={160} /></label>
      <label className="f">Cena (RSD)<input name="price" defaultValue={edit ? String(edit.price_minor / 100) : ''} required inputMode="decimal" pattern="[0-9.,]+" /></label>
      <label className="f">Opis<textarea name="description" defaultValue={edit?.description} rows={2} maxLength={5000} /></label>
      <label className="f">Kategorija<select name="categoryId" defaultValue={edit?.category_id ?? ''}><option value="">—</option>{p.data.categories.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      {kind === 'physical' && <div className="row">{!edit && <label className="f">Početne zalihe<input name="stock" type="number" min={0} defaultValue={0} style={{ width: 110 }} /></label>}<label className="f">Težina (g)<input name="weight" type="number" min={0} defaultValue={edit?.weight_grams ?? ''} style={{ width: 110 }} /></label></div>}
      {kind === 'digital' && <label className="f">Sadržaj za isporuku (tekst/ključ/link){edit?.has_digital_content && <span className="small muted">(postoji — ostavite prazno da ne menjate)</span>}<textarea name="digitalContent" rows={3} required={!edit} maxLength={20000} /></label>}
      {edit && <label className="f">Status<select name="status" defaultValue={edit.status}><option value="active">Aktivan</option><option value="draft">Nacrt</option><option value="archived">Arhiviran</option></select></label>}
      <div className="row"><button className="btn" disabled={busy}>Sačuvaj</button>{edit && <button type="button" className="btn sec" onClick={() => setEdit(null)}>Otkaži</button>}</div>
      <p className="small muted">Promena cene postojećeg proizvoda koju predloži agent uvek traži vaše odobrenje.</p>
      <button type="button" className="btn sec sm" onClick={() => { const n = prompt('Naziv kategorije:'); n && run(() => api(`${base}/categories`, { body: { name: n } }), p.reload); }}>+ Kategorija</button>
      <button type="button" className="btn sec sm" onClick={() => run(() => api(`${base}/integrations/shopify/import`, { body: {} }), p.reload)}>Uvoz iz Shopify simulatora</button>
    </form></div>;
}

function Orders() {
  const { base } = useBiz();
  const list = useApi<any[]>(`${base}/orders`); const [sel, setSel] = useState<string | null>(null);
  const o = useApi<any>(sel ? `${base}/orders/${sel}` : null);
  const { run, busy } = useAction();
  const reload = () => { list.reload(); o.reload(); };
  const SR: Record<string, string> = { processing: 'U pripremu', shipped: 'Poslato', ready_for_pickup: 'Spremno za preuzimanje', delivered: 'Isporučeno', cancelled: 'Otkaži', fulfilled: 'Isporučeno (digitalno)', awaiting_payment: 'Ponovo čeka plaćanje' };
  return <div className="split">
    <div className="card" style={{ padding: 0 }}><div className="list">{!list.data ? <Loading /> : !list.data.length ? <p className="muted" style={{ padding: 10 }}>Nema narudžbina.</p> : list.data.map((x) =>
      <button key={x.id} className={`item ${sel === x.id ? 'sel' : ''}`} onClick={() => setSel(x.id)}><div className="row" style={{ justifyContent: 'space-between' }}><strong>#{x.number} {x.customer_name}</strong><span>{money(x.total_minor, x.currency)}</span></div>
        <div className="small"><Pill s={x.status}>{x.statusSr}</Pill> · {x.payment_method === 'cod' ? 'pouzeće' : 'kartica (sim.)'} · {dt(x.created_at)}</div></button>)}</div></div>
    <div className="card">{!sel ? <Empty>Izaberite narudžbinu.</Empty> : !o.data ? <Loading /> : <>
      <h2>Narudžbina #{o.data.number} <Pill s={o.data.status}>{o.data.statusSr}</Pill></h2>
      <p className="small">{o.data.customer_name} · {o.data.customer_email} {o.data.customer_phone}</p>
      {o.data.shipping_address && <p className="small">Adresa: {o.data.shipping_address.street}, {o.data.shipping_address.postalCode} {o.data.shipping_address.city}</p>}
      <table><tbody>{o.data.lines.map((l: any) => <tr key={l.id}><td>{l.name}</td><td>{l.qty} ×</td><td>{money(l.unit_price_minor, o.data.currency)}</td></tr>)}
        <tr><td>Dostava</td><td /><td>{money(o.data.shipping_minor, o.data.currency)}</td></tr><tr><th>Ukupno</th><th /><th>{money(o.data.total_minor, o.data.currency)}</th></tr></tbody></table>
      <div className="row" style={{ marginTop: 10 }}>{o.data.next.map((s: string) => <button key={s} className={`btn sm ${s === 'cancelled' ? 'sec' : ''}`} disabled={busy} onClick={() => run(() => api(`${base}/orders/${sel}/status`, { body: { status: s } }), reload)}>{SR[s] ?? s}</button>)}
        {o.data.payments.some((p: any) => p.status === 'succeeded') && <button className="btn danger sm" onClick={() => { const r = prompt('Razlog povraćaja (simulacija, samo vlasnik, traži skoru prijavu):'); r && run(() => api(`${base}/orders/${sel}/refund`, { body: { reason: r } }), reload); }}>Povraćaj</button>}</div>
      <h3 style={{ marginTop: 12 }}>Plaćanja</h3>{o.data.payments.length ? <ul className="small">{o.data.payments.map((p: any) => <li key={p.provider_ref}>{p.provider} {p.provider_ref}: <Pill s={p.status} /> {money(p.amount_minor, p.currency)}</li>)}</ul> : <p className="small muted">Pouzeće — naplata pri isporuci.</p>}
      {o.data.deliveries.length > 0 && <><h3>Digitalne isporuke</h3><ul className="small">{o.data.deliveries.map((d: any) => <li key={d.id}>preuzeto {d.download_count}/{d.max_downloads}, ističe {dt(d.expires_at)}</li>)}</ul></>}
      <h3>Istorija</h3><ul className="small">{o.data.events.map((e: any) => <li key={e.id}>{dt(e.created_at)}: {e.from_status ?? '—'} → {e.to_status} {e.note && `(${e.note})`}</li>)}</ul></>}</div></div>;
}

function Shipping() {
  const { base } = useBiz(); const s = useApi<any>(`${base}/shipping`); const { run } = useAction();
  const add = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.currentTarget)) as any;
    run(() => api(`${base}/shipping/rates`, { body: { name: f.name, kind: f.kind, amountMinor: parseMoney(f.amount || '0'), thresholdMinor: f.threshold ? parseMoney(f.threshold) : undefined, perKgMinor: f.perKg ? parseMoney(f.perKg) : undefined } }), s.reload); };
  if (!s.data) return <Loading />;
  return <div className="card"><p className="small muted">Zona: {s.data.zones.map((z: any) => `${z.name} (${z.countries.join(', ')})`).join('; ')}</p>
    <table><thead><tr><th>Način</th><th>Vrsta</th><th>Cena</th><th>Aktivno</th></tr></thead><tbody>{s.data.rates.map((r: any) => <tr key={r.id}><td>{r.name}</td><td>{r.kind}</td><td>{r.kind === 'free_over' ? `besplatno preko ${money(r.threshold_minor)}` : r.kind === 'weight' ? `${money(r.amount_minor)} + ${money(r.per_kg_minor)}/kg` : money(r.amount_minor)}</td>
      <td><input type="checkbox" aria-label={`Aktivno: ${r.name}`} checked={r.active} onChange={(e) => run(() => api(`${base}/shipping/rates/${r.id}`, { method: 'PATCH', body: { active: e.target.checked } }), s.reload)} /></td></tr>)}</tbody></table>
    <form onSubmit={add} className="row" style={{ marginTop: 10, alignItems: 'end' }}><label className="f">Naziv<input name="name" required /></label><label className="f">Vrsta<select name="kind"><option value="flat">Fiksna</option><option value="weight">Po težini</option><option value="free_over">Besplatno preko</option><option value="pickup">Lično preuzimanje</option></select></label>
      <label className="f">Iznos<input name="amount" style={{ width: 100 }} /></label><label className="f">Prag<input name="threshold" style={{ width: 100 }} /></label><label className="f">Po kg<input name="perKg" style={{ width: 90 }} /></label><button className="btn">Dodaj</button></form></div>;
}
