import { useState, type FormEvent } from 'react';
import { useToast, Pill } from '../../ui';
import { EmptyState, Field, Head, Icon, Modal, useConfirm } from '../components';
import { updateBiz, useBiz } from '../store';
import type { Product, Service } from '../types';
import { money, parsePrice, priceInput, uid } from '../util';

type Tab = 'services' | 'products' | 'categories';
const NONE = 'Bez kategorije';

export function CatalogPage() {
  const b = useBiz(); const { push } = useToast(); const confirm = useConfirm();
  const [tab, setTab] = useState<Tab>(b.profile.siteType === 'service' ? 'services' : 'products');
  const [q, setQ] = useState(''); const [cat, setCat] = useState('');
  const [editS, setEditS] = useState<Service | 'new' | null>(null); const [editP, setEditP] = useState<Product | 'new' | null>(null);
  const n = q.trim().toLowerCase();
  const ok = (name: string, desc: string, c: string) => (!n || `${name} ${desc}`.toLowerCase().includes(n)) && (!cat || (c || NONE) === cat);
  const services = b.services.filter((s) => ok(s.name, s.description, s.category));
  const products = b.products.filter((s) => ok(s.name, s.description, s.category));
  const del = async (kind: 'usluga' | 'proizvod', id: string, name: string) => {
    if (!await confirm({ title: `Obrisati ${kind === 'usluga' ? 'uslugu' : 'proizvod'}?`, danger: true, confirm: 'Obriši', body: <p>„{name}" biće uklonjen iz kataloga, Business Brain-a i sa sajta. Ako želite samo privremeno da ga sakrijete, isključite „Aktivno".</p> })) return;
    updateBiz((x) => { if (kind === 'usluga') x.services = x.services.filter((s) => s.id !== id); else x.products = x.products.filter((s) => s.id !== id); }, `Katalog: obrisano „${name}".`);
    push('ok', 'Obrisano iz kataloga.');
  };
  const toggle = (kind: 'usluga' | 'proizvod', id: string) => updateBiz((x) => {
    const list: (Service | Product)[] = kind === 'usluga' ? x.services : x.products; const it = list.find((s) => s.id === id)!; it.active = !it.active;
    x.log.unshift({ id: uid(), at: new Date().toISOString(), actor: 'Vlasnik', text: `Katalog: „${it.name}" je ${it.active ? 'aktiviran' : 'deaktiviran'}.` });
  });
  const stock = (id: string, delta: number | null, set?: number) => updateBiz((x) => {
    const p = x.products.find((s) => s.id === id)!; const before = p.stock ?? 0;
    p.stock = Math.max(0, set ?? before + (delta ?? 0));
  }, undefined);
  const cats = ['', ...new Set([...b.categories, ...b.services.map((s) => s.category || NONE), ...b.products.map((s) => s.category || NONE)])];
  return <>
    <Head title="Proizvodi i usluge" sub="Katalog je deo Business Brain-a: aktivne stavke se odmah prikazuju na sajtu, u predlozima odgovora i u preporukama. Nema plaćanja ni narudžbina u ovoj fazi."
      actions={tab === 'services' ? <button className="btn" onClick={() => setEditS('new')}><Icon n="plus" />Nova usluga</button> : tab === 'products' ? <button className="btn" onClick={() => setEditP('new')}><Icon n="plus" />Novi proizvod</button> : null} />
    <div className="card">
      <div className="tabs" role="tablist">{([['services', `Usluge (${b.services.length})`], ['products', `Proizvodi (${b.products.length})`], ['categories', `Kategorije (${b.categories.length})`]] as [Tab, string][]).map(([k, l]) =>
        <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>
      {tab !== 'categories' && <div className="toolbar"><input type="search" placeholder="Pretraga po nazivu ili opisu…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Pretraga kataloga" />
        <select value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Filter po kategoriji">{cats.map((c) => <option key={c} value={c}>{c || 'Sve kategorije'}</option>)}</select></div>}
      {tab === 'services' && (services.length === 0 ? <EmptyState icon="box" title={b.services.length ? 'Nema rezultata' : 'Još nema usluga'} text={b.services.length ? 'Promenite pretragu ili filter.' : 'Dodajte usluge koje nudite — prikazaće se na sajtu sa cenom i trajanjem.'} action={!b.services.length && <button className="btn" onClick={() => setEditS('new')}>Dodaj uslugu</button>} /> :
        <div className="tw"><table><thead><tr><th>Usluga</th><th>Kategorija</th><th className="num">Cena</th><th className="num">Trajanje</th><th>Aktivno</th><th><span className="sr">Radnje</span></th></tr></thead><tbody>
          {services.map((s) => <tr key={s.id} data-row={s.name}><td><strong>{s.name}</strong>{s.description && <div className="small muted">{s.description}</div>}</td><td>{s.category || <span className="muted">{NONE}</span>}</td>
            <td className="num nowrap">{money(s.priceMinor)}</td><td className="num nowrap">{s.durationMin ? `${s.durationMin} min` : '—'}</td>
            <td><label className="check"><input type="checkbox" checked={s.active} onChange={() => toggle('usluga', s.id)} aria-label={`Aktivno: ${s.name}`} /></label></td>
            <td className="nowrap"><button className="iconbtn" onClick={() => setEditS(s)} aria-label={`Izmeni ${s.name}`}><Icon n="edit" size={16} /></button> <button className="iconbtn" onClick={() => del('usluga', s.id, s.name)} aria-label={`Obriši ${s.name}`}><Icon n="trash" size={16} /></button></td></tr>)}
        </tbody></table></div>)}
      {tab === 'products' && (products.length === 0 ? <EmptyState icon="layers" title={b.products.length ? 'Nema rezultata' : 'Još nema proizvoda'} text={b.products.length ? 'Promenite pretragu ili filter.' : 'Dodajte fizičke ili digitalne proizvode. Zalihe se vode lokalno u demo podacima.'} action={!b.products.length && <button className="btn" onClick={() => setEditP('new')}>Dodaj proizvod</button>} /> :
        <div className="tw"><table><thead><tr><th>Proizvod</th><th>Kategorija</th><th className="num">Cena</th><th>Zaliha</th><th>Aktivno</th><th><span className="sr">Radnje</span></th></tr></thead><tbody>
          {products.map((s) => <tr key={s.id} data-row={s.name}><td><strong>{s.name}</strong> {s.kind === 'digital' && <Pill s="info">digitalno</Pill>}{s.description && <div className="small muted">{s.description}</div>}</td><td>{s.category || <span className="muted">{NONE}</span>}</td>
            <td className="num nowrap">{money(s.priceMinor)}</td>
            <td className="nowrap">{s.kind === 'digital' || s.stock === null ? <span className="muted">neograničeno</span> : <span className="row" style={{ gap: 4 }}>
              <button className="iconbtn" onClick={() => stock(s.id, -1)} disabled={(s.stock ?? 0) <= 0} aria-label={`Smanji zalihu ${s.name}`}>−</button>
              <strong style={{ minWidth: 28, textAlign: 'center' }} data-stock>{s.stock}</strong>
              <button className="iconbtn" onClick={() => stock(s.id, 1)} aria-label={`Povećaj zalihu ${s.name}`}>+</button>
              {s.stock! <= 0 ? <Pill s="err">nema</Pill> : s.stock! <= 3 ? <Pill s="warn">nisko</Pill> : null}</span>}</td>
            <td><label className="check"><input type="checkbox" checked={s.active} onChange={() => toggle('proizvod', s.id)} aria-label={`Aktivno: ${s.name}`} /></label></td>
            <td className="nowrap"><button className="iconbtn" onClick={() => setEditP(s)} aria-label={`Izmeni ${s.name}`}><Icon n="edit" size={16} /></button> <button className="iconbtn" onClick={() => del('proizvod', s.id, s.name)} aria-label={`Obriši ${s.name}`}><Icon n="trash" size={16} /></button></td></tr>)}
        </tbody></table></div>)}
      {tab === 'categories' && <Categories />}
    </div>
    {editS && <ServiceModal item={editS === 'new' ? null : editS} onClose={() => setEditS(null)} />}
    {editP && <ProductModal item={editP === 'new' ? null : editP} onClose={() => setEditP(null)} />}
  </>;
}

function Categories() {
  const b = useBiz(); const { push } = useToast(); const confirm = useConfirm();
  const [name, setName] = useState(''); const [err, setErr] = useState<string>();
  const used = (c: string) => b.services.filter((s) => s.category === c).length + b.products.filter((s) => s.category === c).length;
  const add = (e: FormEvent) => {
    e.preventDefault(); const c = name.trim();
    if (c.length < 2) { setErr('Unesite bar 2 znaka.'); return; }
    if (b.categories.some((x) => x.toLowerCase() === c.toLowerCase())) { setErr('Kategorija već postoji.'); return; }
    updateBiz((x) => { x.categories.push(c); }, `Katalog: dodata kategorija „${c}".`); setName(''); setErr(undefined); push('ok', 'Kategorija je dodata.');
  };
  const rename = (old: string, next: string) => {
    const c = next.trim(); if (!c || c === old) return;
    if (b.categories.some((x) => x.toLowerCase() === c.toLowerCase())) { push('err', 'Kategorija sa tim nazivom već postoji.'); return; }
    updateBiz((x) => { x.categories = x.categories.map((k) => (k === old ? c : k)); for (const s of [...x.services, ...x.products]) if (s.category === old) s.category = c; }, `Katalog: kategorija „${old}" preimenovana u „${c}".`);
    push('ok', 'Kategorija je preimenovana.');
  };
  const remove = async (c: string) => {
    const u = used(c);
    if (!await confirm({ title: 'Obrisati kategoriju?', danger: true, confirm: 'Obriši', body: <p>Kategorija „{c}" biće obrisana.{u ? ` ${u} stavki prelazi u „${NONE}".` : ''}</p> })) return;
    updateBiz((x) => { x.categories = x.categories.filter((k) => k !== c); for (const s of [...x.services, ...x.products]) if (s.category === c) s.category = ''; }, `Katalog: obrisana kategorija „${c}".`);
    push('ok', 'Kategorija je obrisana.');
  };
  return <div className="stack">
    <form className="row" onSubmit={add} noValidate style={{ alignItems: 'flex-end' }}><Field label="Nova kategorija" error={err}><input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} /></Field><button className="btn" type="submit"><Icon n="plus" />Dodaj</button></form>
    {b.categories.length === 0 ? <EmptyState icon="layers" title="Nema kategorija" text="Kategorije pomažu da organizujete katalog i filtrirate pretragu." /> :
      <div className="tw"><table><thead><tr><th>Kategorija</th><th className="num">Stavki</th><th><span className="sr">Radnje</span></th></tr></thead><tbody>
        {b.categories.map((c) => <tr key={c}><td><input defaultValue={c} onBlur={(e) => rename(c, e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} aria-label={`Naziv kategorije ${c}`} /></td><td className="num">{used(c)}</td>
          <td><button className="iconbtn" onClick={() => remove(c)} aria-label={`Obriši kategoriju ${c}`}><Icon n="trash" size={16} /></button></td></tr>)}
      </tbody></table></div>}
  </div>;
}

function CategorySelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const b = useBiz();
  return <select value={value} onChange={(e) => onChange(e.target.value)}><option value="">{NONE}</option>{b.categories.map((c) => <option key={c} value={c}>{c}</option>)}</select>;
}

function ServiceModal({ item, onClose }: { item: Service | null; onClose: () => void }) {
  const { push } = useToast();
  const [f, setF] = useState({ name: item?.name ?? '', description: item?.description ?? '', price: priceInput(item?.priceMinor ?? null), duration: item?.durationMin ? String(item.durationMin) : '', category: item?.category ?? '', active: item?.active ?? true });
  const [err, setErr] = useState<Record<string, string>>({});
  const submit = (e: FormEvent) => {
    e.preventDefault(); const er: Record<string, string> = {};
    const price = parsePrice(f.price); const dur = f.duration.trim() ? Number(f.duration) : null;
    if (f.name.trim().length < 2) er.name = 'Naziv mora imati bar 2 znaka.';
    if (Number.isNaN(price) || (price !== null && price > 100_000_000)) er.price = 'Cena nije ispravna (npr. 1.800 ili 1800,50). Ostavite prazno za „cena na upit".';
    if (dur !== null && (!Number.isInteger(dur) || dur < 5 || dur > 720)) er.duration = 'Trajanje u minutima, od 5 do 720.';
    setErr(er); if (Object.keys(er).length) return;
    const data = { name: f.name.trim(), description: f.description.trim(), priceMinor: price, durationMin: dur, category: f.category, active: f.active };
    updateBiz((x) => { if (item) x.services = x.services.map((s) => (s.id === item.id ? { ...s, ...data } : s)); else x.services.push({ id: uid(), ...data }); }, `Katalog: ${item ? 'izmenjena' : 'dodata'} usluga „${data.name}".`);
    push('ok', item ? 'Usluga je izmenjena.' : 'Usluga je dodata — vidljiva je i na sajtu.'); onClose();
  };
  return <Modal title={item ? 'Izmena usluge' : 'Nova usluga'} onClose={onClose} footer={<><button className="btn sec" onClick={onClose}>Otkaži</button><button className="btn" type="submit" form="svcf">Sačuvaj</button></>}>
    <form id="svcf" className="form" onSubmit={submit} noValidate>
      <Field label="Naziv usluge" error={err.name}><input name="name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={80} /></Field>
      <Field label="Opis" hint="opciono"><textarea name="description" rows={2} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} maxLength={300} /></Field>
      <div className="cols">
        <Field label="Cena (RSD)" hint="prazno = na upit" error={err.price}><input name="price" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} inputMode="decimal" /></Field>
        <Field label="Trajanje (min)" error={err.duration}><input name="duration" value={f.duration} onChange={(e) => setF({ ...f, duration: e.target.value })} inputMode="numeric" /></Field>
        <Field label="Kategorija"><CategorySelect value={f.category} onChange={(v) => setF({ ...f, category: v })} /></Field>
      </div>
      <label className="check"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />Aktivno (prikazuje se na sajtu)</label>
    </form></Modal>;
}

function ProductModal({ item, onClose }: { item: Product | null; onClose: () => void }) {
  const { push } = useToast();
  const [f, setF] = useState({ name: item?.name ?? '', description: item?.description ?? '', price: priceInput(item?.priceMinor ?? null), kind: item?.kind ?? 'physical' as Product['kind'], stock: item?.stock === null || item?.stock === undefined ? '' : String(item.stock), category: item?.category ?? '', active: item?.active ?? true });
  const [err, setErr] = useState<Record<string, string>>({});
  const submit = (e: FormEvent) => {
    e.preventDefault(); const er: Record<string, string> = {};
    const price = parsePrice(f.price); const st = f.kind === 'physical' ? (f.stock.trim() ? Number(f.stock) : 0) : null;
    if (f.name.trim().length < 2) er.name = 'Naziv mora imati bar 2 znaka.';
    if (price === null || Number.isNaN(price) || price <= 0 || price > 100_000_000) er.price = 'Unesite cenu veću od 0 (npr. 1.200 ili 1200,50).';
    if (st !== null && (!Number.isInteger(st) || st < 0 || st > 100000)) er.stock = 'Zaliha mora biti ceo broj od 0 do 100.000.';
    setErr(er); if (Object.keys(er).length) return;
    const data = { name: f.name.trim(), description: f.description.trim(), priceMinor: price as number, kind: f.kind, stock: st, category: f.category, active: f.active };
    updateBiz((x) => { if (item) x.products = x.products.map((s) => (s.id === item.id ? { ...s, ...data } : s)); else x.products.push({ id: uid(), ...data }); }, `Katalog: ${item ? 'izmenjen' : 'dodat'} proizvod „${data.name}".`);
    push('ok', item ? 'Proizvod je izmenjen.' : 'Proizvod je dodat — vidljiv je i na sajtu.'); onClose();
  };
  return <Modal title={item ? 'Izmena proizvoda' : 'Novi proizvod'} onClose={onClose} footer={<><button className="btn sec" onClick={onClose}>Otkaži</button><button className="btn" type="submit" form="prodf">Sačuvaj</button></>}>
    <form id="prodf" className="form" onSubmit={submit} noValidate>
      <Field label="Naziv proizvoda" error={err.name}><input name="name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={80} /></Field>
      <Field label="Opis" hint="opciono"><textarea name="description" rows={2} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} maxLength={300} /></Field>
      <div className="cols">
        <Field label="Cena (RSD)" error={err.price}><input name="price" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} inputMode="decimal" /></Field>
        <Field label="Vrsta"><select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as Product['kind'] })}><option value="physical">Fizički proizvod</option><option value="digital">Digitalni proizvod</option></select></Field>
        {f.kind === 'physical' && <Field label="Zaliha (kom.)" error={err.stock}><input name="stock" value={f.stock} onChange={(e) => setF({ ...f, stock: e.target.value })} inputMode="numeric" /></Field>}
        <Field label="Kategorija"><CategorySelect value={f.category} onChange={(v) => setF({ ...f, category: v })} /></Field>
      </div>
      <label className="check"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />Aktivno (prikazuje se na sajtu)</label>
      <p className="small muted" style={{ margin: 0 }}>Ovo je katalog za prikaz. Kupovina, korpa i plaćanje nisu deo ove faze.</p>
    </form></Modal>;
}
