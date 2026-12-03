import { useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useToast } from '../../ui';
import { EmptyState, Field, Head, Icon, Modal, useConfirm } from '../components';
import { updateBiz, useBiz } from '../store';
import { DAY_SR, FACT_CAT_SR, INDUSTRY_SR, SITE_TYPE_SR, type Fact, type FactCategory } from '../types';
import { ago, money, nowIso, uid } from '../util';

const CATS = Object.keys(FACT_CAT_SR) as FactCategory[];
type Filter = 'all' | 'profile' | 'catalog' | FactCategory;
const labels = (c: FactCategory) => c === 'faq' ? { t: 'Pitanje', x: 'Odgovor' } : c === 'policy' ? { t: 'Naziv pravila', x: 'Tekst pravila' } : { t: 'Naslov', x: 'Sadržaj' };

export function BrainPage() {
  const b = useBiz(); const p = b.profile; const { push } = useToast(); const confirm = useConfirm();
  const [q, setQ] = useState(''); const [filter, setFilter] = useState<Filter>('all');
  const [edit, setEdit] = useState<Fact | 'new' | null>(null);
  const n = q.trim().toLowerCase();
  const match = (...xs: string[]) => !n || xs.some((x) => x.toLowerCase().includes(n));
  const profileItems = useMemo(() => [
    { k: 'Naziv', v: p.name }, { k: 'Vrsta poslovanja', v: SITE_TYPE_SR[p.siteType] }, { k: 'Delatnost', v: INDUSTRY_SR[p.industry] ?? p.industry },
    { k: 'Slogan', v: p.tagline }, { k: 'Opis', v: p.description }, { k: 'Telefon', v: p.phone }, { k: 'Email', v: p.email },
    { k: 'Adresa', v: [p.address, p.city].filter(Boolean).join(', ') },
    { k: 'Radno vreme', v: p.hours.every((h) => h.closed) ? '' : p.hours.map((h) => `${DAY_SR[h.day].slice(0, 3)} ${h.closed ? 'zatvoreno' : `${h.open}–${h.close}`}`).join(' · ') },
  ], [p]);
  const facts = b.facts.filter((f) => (filter === 'all' || filter === f.category) && match(f.title, f.text));
  const showProfile = filter === 'all' || filter === 'profile';
  const showCatalog = filter === 'all' || filter === 'catalog';
  const catalog = [...b.services.map((s) => ({ id: s.id, name: s.name, d: `Usluga · ${money(s.priceMinor)}${s.durationMin ? ` · ${s.durationMin} min` : ''}`, active: s.active })),
    ...b.products.map((x) => ({ id: x.id, name: x.name, d: `${x.kind === 'digital' ? 'Digitalni proizvod' : 'Proizvod'} · ${money(x.priceMinor)}${x.kind === 'physical' ? ` · zaliha ${x.stock ?? '—'}` : ''}`, active: x.active }))].filter((x) => match(x.name, x.d));
  const remove = async (f: Fact) => {
    if (!await confirm({ title: 'Obrisati informaciju?', danger: true, confirm: 'Obriši', body: <><p>„{f.title}" biće uklonjeno iz Business Brain-a.</p><p className="small muted">{FACT_CAT_SR[f.category].onSite} — više se neće prikazivati.</p></> })) return;
    updateBiz((x) => { x.facts = x.facts.filter((y) => y.id !== f.id); }, `Business Brain: obrisano „${f.title}".`); push('ok', 'Informacija je obrisana.');
  };
  const count = (c: Filter) => c === 'all' ? b.facts.length + profileItems.filter((x) => x.v).length + b.services.length + b.products.length : c === 'profile' ? profileItems.filter((x) => x.v).length : c === 'catalog' ? b.services.length + b.products.length : b.facts.filter((f) => f.category === c).length;
  const chips: [Filter, string][] = [['all', 'Sve'], ['profile', 'Iz profila'], ['catalog', 'Usluge i proizvodi'], ...CATS.map((c) => [c, FACT_CAT_SR[c].label] as [Filter, string])];
  return <>
    <Head title="Business Brain" sub="Centralno mesto sa svim informacijama o vašem biznisu. Sajt, Inbox predlozi i AI menadžer koriste samo ono što je ovde — ništa ne izmišljaju." actions={<button className="btn" onClick={() => setEdit('new')}><Icon n="plus" />Dodaj informaciju</button>} />
    <div className="card">
      <div className="toolbar"><input type="search" placeholder="Pretraži Business Brain…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Pretraga" /></div>
      <div className="row" role="group" aria-label="Kategorije" style={{ gap: 6, marginBottom: 6 }}>{chips.map(([k, l]) => <button key={k} className={`btn sm ${filter === k ? '' : 'sec'}`} aria-pressed={filter === k} onClick={() => setFilter(k)}>{l} <span className="tiny" style={{ opacity: .8 }}>{count(k)}</span></button>)}</div>
    </div>
    <div className="stack" style={{ marginTop: 14 }}>
      {showProfile && <div className="card">
        <div className="card-h"><h2><Icon n="user" />Iz poslovnog profila</h2><Link className="btn sec sm" to="/profil">Uredi u profilu</Link></div>
        <p className="small muted" style={{ marginTop: -6 }}>Ovi podaci se uređuju u poslovnom profilu i automatski se koriste na sajtu (naziv, slogan, opis, kontakt, radno vreme).</p>
        <div className="tw"><table><tbody>{profileItems.filter((x) => match(x.k, x.v)).map((x) => <tr key={x.k}><th scope="row" style={{ width: 170 }}>{x.k}</th><td>{x.v || <span className="muted">nije uneto</span>}</td></tr>)}</tbody></table></div>
      </div>}
      {showCatalog && <div className="card">
        <div className="card-h"><h2><Icon n="box" />Usluge i proizvodi</h2><Link className="btn sec sm" to="/katalog">Uredi u katalogu</Link></div>
        {catalog.length === 0 ? <p className="muted">{n ? 'Nema rezultata.' : 'Katalog je prazan.'}</p> : catalog.map((x) => <div className="list-item" key={x.id}><div className="body"><div className="title">{x.name}{!x.active && <span className="chip" style={{ marginLeft: 6 }}>neaktivno — ne prikazuje se</span>}</div><div className="small muted">{x.d}</div></div></div>)}
      </div>}
      {(filter === 'all' ? CATS : CATS.filter((c) => c === filter)).map((c) => {
        const list = facts.filter((f) => f.category === c);
        if (filter === 'all' && !list.length && n) return null;
        return <div className="card" key={c}>
          <div className="card-h"><h2>{FACT_CAT_SR[c].label} <span className="chip">{list.length}</span></h2><span className="small muted">{FACT_CAT_SR[c].onSite}</span></div>
          {list.length === 0 ? <EmptyState icon="brain" title={n ? 'Nema rezultata' : 'Još ništa ovde'} text={FACT_CAT_SR[c].hint} action={!n && <button className="btn sec sm" onClick={() => setEdit({ id: '', category: c, title: '', text: '', createdAt: '', updatedAt: '' })}><Icon n="plus" size={15} />Dodaj</button>} /> :
            list.map((f) => <div className="list-item" key={f.id} data-fact={f.title}>
              <div className="body"><div className="title">{f.title}</div><div className="small" style={{ whiteSpace: 'pre-wrap' }}>{f.text}</div><div className="tiny muted">Izmenjeno {ago(f.updatedAt)}</div></div>
              <button className="iconbtn" onClick={() => setEdit(f)} aria-label={`Izmeni: ${f.title}`}><Icon n="edit" size={16} /></button>
              <button className="iconbtn" onClick={() => remove(f)} aria-label={`Obriši: ${f.title}`}><Icon n="trash" size={16} /></button>
            </div>)}
        </div>;
      })}
    </div>
    {edit && <FactModal fact={edit === 'new' ? null : edit} defaultCat={filter !== 'all' && filter !== 'profile' && filter !== 'catalog' ? filter : 'faq'} onClose={() => setEdit(null)} />}
  </>;
}

function FactModal({ fact, defaultCat, onClose }: { fact: Fact | null; defaultCat: FactCategory; onClose: () => void }) {
  const { push } = useToast();
  const isNew = !fact?.id;
  const [cat, setCat] = useState<FactCategory>(fact?.category ?? defaultCat);
  const [title, setTitle] = useState(fact?.title ?? ''); const [text, setText] = useState(fact?.text ?? '');
  const [err, setErr] = useState<{ t?: string; x?: string }>({});
  const L = labels(cat);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const er: { t?: string; x?: string } = {};
    if (title.trim().length < 2) er.t = 'Unesite bar 2 znaka.'; if (title.length > 120) er.t = 'Najviše 120 znakova.';
    if (text.trim().length < 2) er.x = 'Unesite bar 2 znaka.'; if (text.length > 1000) er.x = 'Najviše 1000 znakova.';
    setErr(er); if (er.t || er.x) return;
    updateBiz((b) => {
      if (isNew) b.facts.push({ id: uid(), category: cat, title: title.trim(), text: text.trim(), createdAt: nowIso(), updatedAt: nowIso() });
      else b.facts = b.facts.map((f) => (f.id === fact!.id ? { ...f, category: cat, title: title.trim(), text: text.trim(), updatedAt: nowIso() } : f));
    }, `Business Brain: ${isNew ? 'dodato' : 'izmenjeno'} „${title.trim()}" (${FACT_CAT_SR[cat].label}).`);
    push('ok', isNew ? 'Informacija je dodata u Business Brain.' : 'Izmena je sačuvana.'); onClose();
  };
  return <Modal title={isNew ? 'Nova informacija' : 'Izmena informacije'} onClose={onClose} footer={<><button className="btn sec" onClick={onClose}>Otkaži</button><button className="btn" type="submit" form="factf">Sačuvaj</button></>}>
    <form id="factf" className="form" onSubmit={submit} noValidate>
      <Field label="Kategorija" hint={FACT_CAT_SR[cat].onSite}><select value={cat} onChange={(e) => setCat(e.target.value as FactCategory)}>{CATS.map((c) => <option key={c} value={c}>{FACT_CAT_SR[c].label}</option>)}</select></Field>
      <Field label={L.t} error={err.t}><input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} name="title" /></Field>
      <Field label={L.x} error={err.x}><textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} name="text" /></Field>
      <p className="small muted" style={{ margin: 0 }}>{FACT_CAT_SR[cat].hint}</p>
    </form></Modal>;
}
