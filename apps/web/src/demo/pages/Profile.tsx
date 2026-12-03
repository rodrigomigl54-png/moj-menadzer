import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useToast, Pill } from '../../ui';
import { Field, Head, Icon, Modal, useConfirm } from '../components';
import { createBusiness, deleteBusiness, setActive, updateBiz, useBiz, useDemo } from '../store';
import { DAY_SR, INDUSTRY_SR, SITE_TYPE_SR, type Profile, type SiteType } from '../types';
import { isEmail, isPhone, money } from '../util';

type Errors = Partial<Record<string, string>>;
export function validateProfile(p: Profile): Errors {
  const e: Errors = {};
  if (p.name.trim().length < 2) e.name = 'Naziv mora imati bar 2 znaka.';
  if (p.name.length > 80) e.name = 'Naziv može imati najviše 80 znakova.';
  if (p.tagline.length > 120) e.tagline = 'Slogan može imati najviše 120 znakova.';
  if (p.description.length > 600) e.description = 'Opis može imati najviše 600 znakova.';
  if (p.email.trim() && !isEmail(p.email.trim())) e.email = 'Email adresa nije ispravna.';
  if (p.phone.trim() && !isPhone(p.phone.trim())) e.phone = 'Telefon može sadržati cifre, razmake, +, -, /, ( ).';
  if (!/^#[0-9a-f]{6}$/i.test(p.brandColor)) e.brandColor = 'Boja mora biti u formatu #RRGGBB.';
  p.hours.forEach((h) => { if (!h.closed && h.open >= h.close) e[`h-${h.day}`] = 'Kraj mora biti posle početka.'; });
  return e;
}

export function ProfilePage() {
  const s = useDemo(); const b = useBiz(); const { push } = useToast(); const confirm = useConfirm();
  const [f, setF] = useState<Profile>(b.profile);
  const [errors, setErrors] = useState<Errors>({});
  const [creating, setCreating] = useState(false);
  useEffect(() => { setF(b.profile); setErrors({}); }, [b.id]);
  const dirty = JSON.stringify(f) !== JSON.stringify(b.profile);
  const set = <K extends keyof Profile>(k: K, v: Profile[K]) => setF((x) => ({ ...x, [k]: v }));
  const setHour = (day: string, patch: Partial<Profile['hours'][number]>) => setF((x) => ({ ...x, hours: x.hours.map((h) => (h.day === day ? { ...h, ...patch } : h)) }));
  const save = (e: FormEvent) => {
    e.preventDefault();
    const er = validateProfile(f); setErrors(er);
    if (Object.keys(er).length) { push('err', 'Profil nije sačuvan — ispravite označena polja.'); return; }
    const clean = { ...f, name: f.name.trim(), email: f.email.trim(), phone: f.phone.trim(), brandColor: f.brandColor.toLowerCase() };
    updateBiz((x) => { x.profile = clean; }, 'Poslovni profil je izmenjen.');
    setF(clean); push('ok', 'Profil je sačuvan. Promene su vidljive u Business Brain-u i na sajtu.');
  };
  const remove = async (id: string, name: string) => {
    if (!await confirm({ title: 'Obrisati poslovni profil?', danger: true, confirm: 'Obriši profil', body: <p>Biće obrisani profil „{name}" i svi njegovi demo podaci (Business Brain, katalog, sajt i verzije, razgovori). Ovo se ne može poništiti, ali uvek možete resetovati demo na početno stanje.</p> })) return;
    try { deleteBusiness(id); push('ok', `Profil „${name}" je obrisan.`); } catch (x) { push('err', (x as Error).message); }
  };
  return <>
    <Head title="Poslovni profil" sub="Osnovni podaci o biznisu. Koriste se u Business Brain-u, u predlozima odgovora i na sajtu (naziv, slogan, opis, kontakt i radno vreme)." actions={<button className="btn" onClick={() => setCreating(true)}><Icon n="plus" />Novi profil</button>} />
    <div className="stack">
      <div className="card">
        <div className="card-h"><h2>Vaši demo profili</h2><span className="small muted">{s.businesses.length} {s.businesses.length === 1 ? 'profil' : 'profila'}</span></div>
        <div className="modules">{s.businesses.map((x) => <div key={x.id} className="module" style={x.id === b.id ? { borderColor: 'var(--primary)' } : undefined}>
          <span className="mi"><Icon n="user" /></span>
          <span style={{ flex: 1, minWidth: 0 }}><span className="mt">{x.profile.name}</span><br /><span className="md">{SITE_TYPE_SR[x.profile.siteType]}</span><br />
            <span className="row" style={{ gap: 6, marginTop: 6 }}>{x.id === b.id ? <Pill s="info">aktivan</Pill> : <button className="btn sec sm" onClick={() => { setActive(x.id); push('info', `Aktivan profil: ${x.profile.name}`); }}>Otvori</button>}
              {s.businesses.length > 1 && <button className="btn danger sec sm" onClick={() => remove(x.id, x.profile.name)} aria-label={`Obriši ${x.profile.name}`}><Icon n="trash" size={15} /></button>}</span></span>
        </div>)}</div>
      </div>
      <form className="card form" onSubmit={save} noValidate aria-label="Izmena poslovnog profila">
        <div className="card-h"><h2>Podaci o biznisu</h2>{dirty ? <Pill s="warn">nesačuvane izmene</Pill> : <Pill s="ok">sačuvano</Pill>}</div>
        <fieldset><legend>Vrsta poslovanja</legend>
          <div className="seg" role="radiogroup" aria-label="Vrsta poslovanja">{(Object.keys(SITE_TYPE_SR) as SiteType[]).map((k) => <button type="button" key={k} role="radio" aria-checked={f.siteType === k} onClick={() => set('siteType', k)}>{SITE_TYPE_SR[k]}</button>)}</div>
          <span className="small muted">Određuje izgled sajta (usluge, prodavnica proizvoda ili digitalni proizvodi). Postojeći sajt zadržava svoje verzije.</span>
        </fieldset>
        <div className="cols">
          <Field label="Naziv firme" error={errors.name}><input name="name" value={f.name} onChange={(e) => set('name', e.target.value)} maxLength={80} required /></Field>
          <Field label="Delatnost"><select value={f.industry} onChange={(e) => set('industry', e.target.value)}>{Object.entries(INDUSTRY_SR).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        </div>
        <Field label="Slogan" hint="kratka rečenica za vrh sajta" error={errors.tagline}><input name="tagline" value={f.tagline} onChange={(e) => set('tagline', e.target.value)} maxLength={120} /></Field>
        <Field label="Opis firme" hint={'koristi se u sekciji „O nama“'} error={errors.description}><textarea name="description" rows={3} value={f.description} onChange={(e) => set('description', e.target.value)} maxLength={600} /></Field>
        <div className="cols">
          <Field label="Telefon" error={errors.phone}><input name="phone" value={f.phone} onChange={(e) => set('phone', e.target.value)} inputMode="tel" placeholder="+381 …" /></Field>
          <Field label="Email" error={errors.email}><input name="email" type="email" value={f.email} onChange={(e) => set('email', e.target.value)} /></Field>
          <Field label="Adresa" hint="demo tekst"><input name="address" value={f.address} onChange={(e) => set('address', e.target.value)} maxLength={120} /></Field>
          <Field label="Grad"><input name="city" value={f.city} onChange={(e) => set('city', e.target.value)} maxLength={60} /></Field>
          <Field label="Boja brenda" error={errors.brandColor}><span className="row"><input type="color" value={/^#[0-9a-f]{6}$/i.test(f.brandColor) ? f.brandColor : '#000000'} onChange={(e) => set('brandColor', e.target.value)} aria-label="Izbor boje" style={{ width: 48, padding: 2 }} /><input value={f.brandColor} onChange={(e) => set('brandColor', e.target.value)} maxLength={7} style={{ width: 110 }} aria-label="Boja brenda (heks)" /></span></Field>
        </div>
        <fieldset><legend>Radno vreme</legend>
          <div className="tw"><table><tbody>{f.hours.map((h) => <tr key={h.day}>
            <th scope="row" style={{ width: 120 }}>{DAY_SR[h.day]}</th>
            <td><label className="check"><input type="checkbox" checked={h.closed} onChange={(e) => setHour(h.day, { closed: e.target.checked })} />Ne radi</label></td>
            <td><span className="row" style={{ gap: 6 }}><input type="time" value={h.open} disabled={h.closed} onChange={(e) => setHour(h.day, { open: e.target.value })} aria-label={`${DAY_SR[h.day]} od`} />–<input type="time" value={h.close} disabled={h.closed} onChange={(e) => setHour(h.day, { close: e.target.value })} aria-label={`${DAY_SR[h.day]} do`} /></span>
              {errors[`h-${h.day}`] && <span className="ferr">{errors[`h-${h.day}`]}</span>}</td></tr>)}</tbody></table></div>
        </fieldset>
        <div className="row"><button className="btn" type="submit" disabled={!dirty}><Icon n="check" />Sačuvaj profil</button><button className="btn sec" type="button" disabled={!dirty} onClick={() => { setF(b.profile); setErrors({}); }}>Odbaci izmene</button></div>
      </form>
      <div className="card">
        <div className="card-h"><h2>Usluge i proizvodi</h2><Link to="/katalog" className="btn sec sm">Upravljaj katalogom</Link></div>
        {b.services.length + b.products.length === 0 ? <p className="muted">Još nema usluga ni proizvoda. <Link to="/katalog">Dodajte prvu stavku</Link>.</p> :
          <div className="tw"><table><thead><tr><th>Naziv</th><th>Vrsta</th><th className="num">Cena</th></tr></thead><tbody>
            {[...b.services.map((x) => ({ id: x.id, name: x.name, t: 'Usluga', price: x.priceMinor, active: x.active })), ...b.products.map((x) => ({ id: x.id, name: x.name, t: x.kind === 'digital' ? 'Digitalni proizvod' : 'Proizvod', price: x.priceMinor as number | null, active: x.active }))].slice(0, 8)
              .map((x) => <tr key={x.id}><td>{x.name}{!x.active && <> <Pill s="disabled">neaktivno</Pill></>}</td><td className="muted">{x.t}</td><td className="num nowrap">{money(x.price)}</td></tr>)}
          </tbody></table></div>}
      </div>
    </div>
    {creating && <NewProfile onClose={() => setCreating(false)} />}
  </>;
}

function NewProfile({ onClose }: { onClose: () => void }) {
  const { push } = useToast();
  const [name, setName] = useState(''); const [siteType, setSiteType] = useState<SiteType>('service'); const [industry, setIndustry] = useState('general');
  const [err, setErr] = useState<string>();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) { setErr('Naziv mora imati bar 2 znaka.'); return; }
    createBusiness({ name, siteType, industry }); push('ok', `Napravljen je profil „${name.trim()}". Dopunite podatke ispod.`); onClose();
  };
  return <Modal title="Novi demo poslovni profil" onClose={onClose} footer={<><button className="btn sec" onClick={onClose}>Otkaži</button><button className="btn" type="submit" form="newbiz">Napravi profil</button></>}>
    <form id="newbiz" className="form" onSubmit={submit} noValidate>
      <Field label="Naziv firme" error={err}><input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus /></Field>
      <Field label="Vrsta poslovanja"><select value={siteType} onChange={(e) => setSiteType(e.target.value as SiteType)}>{Object.entries(SITE_TYPE_SR).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
      <Field label="Delatnost"><select value={industry} onChange={(e) => setIndustry(e.target.value)}>{Object.entries(INDUSTRY_SR).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
      <p className="small muted" style={{ margin: 0 }}>Profil se čuva samo u ovom pregledaču. Koristite izmišljene podatke.</p>
    </form></Modal>;
}
