import { Link } from 'react-router-dom';
import { useToast, Pill } from '../../ui';
import { Head, Icon, useConfirm } from '../components';
import { STORAGE_KEY, isStorageOk, resetDemo, update, useDemo } from '../store';
import type { Theme } from '../types';

export function SettingsPage() {
  const s = useDemo(); const { push } = useToast(); const confirm = useConfirm();
  const size = (() => { try { return (localStorage.getItem(STORAGE_KEY) ?? '').length; } catch { return 0; } })();
  const reset = async () => {
    if (!await confirm({ title: 'Vratiti demo na početno stanje?', danger: true, confirm: 'Vrati na početno stanje', body: <>
      <p>Brišu se SVE izmene u ovom pregledaču: profili, Business Brain, katalog, sajtovi i verzije, razgovori, odluke agenata i dnevnik.</p>
      <p className="small muted">Ponovo se učitavaju tri početna demo profila sa sintetičkim podacima. Ova radnja ne može da se poništi.</p></> })) return;
    resetDemo(); push('ok', 'Demo je vraćen na početno stanje.');
  };
  return <>
    <Head title="Podešavanja demo-a" sub="Izgled, lokalni podaci i ograničenja ove demonstracione verzije." />
    <div className="grid2">
      <div className="stack">
        <div className="card">
          <div className="card-h"><h2><Icon n="gear" />Izgled</h2></div>
          <div className="seg" role="group" aria-label="Tema aplikacije">{([['light', 'Svetla'], ['dark', 'Tamna'], ['system', 'Prati sistem']] as [Theme, string][]).map(([k, l]) =>
            <button key={k} aria-pressed={s.theme === k} onClick={() => { update((x) => { x.theme = k; }); push('ok', `Tema: ${l.toLowerCase()}.`); }}>{l}</button>)}</div>
        </div>
        <div className="card">
          <div className="card-h"><h2><Icon n="box" />Lokalni podaci</h2>{isStorageOk() ? <Pill s="ok">čuvanje radi</Pill> : <Pill s="err">čuvanje nije dostupno</Pill>}</div>
          <ul className="small" style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 4 }}>
            <li>Svi podaci se čuvaju <strong>samo u ovom pregledaču</strong> (localStorage, ključ <code>{STORAGE_KEY}</code>, oko {Math.max(1, Math.round(size / 1024))} KB).</li>
            <li>Ništa se ne šalje na server — demo nema backend i ne otvara mrežne veze.</li>
            <li>Drugi pregledač ili privatni prozor počinje od početnih demo podataka.</li>
            <li>Brisanje podataka sajta u pregledaču briše i demo izmene.</li>
            <li>Profila u demo-u: {s.businesses.length}.</li>
          </ul>
        </div>
        <div className="card stopcard">
          <div className="card-h"><h2><Icon n="alert" />Vraćanje na početno stanje</h2></div>
          <p className="small" style={{ marginTop: 0 }}>Briše sve vaše izmene i ponovo učitava početne sintetičke podatke.</p>
          <button className="btn danger" onClick={reset} data-testid="reset">Vrati demo na početno stanje</button>
        </div>
      </div>
      <div className="card">
        <div className="card-h"><h2><Icon n="info" />Ograničenja demo verzije</h2></div>
        <ul className="small" style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 6 }}>
          <li><strong>Podaci su sintetički.</strong> Firme, kupci, adrese i telefoni su izmišljeni.</li>
          <li><strong>Nema AI modela.</strong> Preporuke, predlozi odgovora i odgovori menadžera nastaju po unapred definisanim pravilima.</li>
          <li><strong>Inbox je simulacija.</strong> Nijedan kanal nije povezan i nijedna poruka se ne šalje.</li>
          <li><strong>Sajt se ne objavljuje.</strong> Website Builder prikazuje sajt samo u pregledu unutar aplikacije.</li>
          <li><strong>Nema plaćanja, korpe ni porudžbina.</strong> Cene su informativne.</li>
          <li><strong>Nema naloga i prijave.</strong> Demo je jedan lokalni korisnik.</li>
          <li><strong>Autonomni režim agenata</strong> je prikazan samo kao buduća funkcija.</li>
        </ul>
        <p className="small muted" style={{ marginBottom: 0 }}>Šta dolazi kasnije: <Link to="/sledece-faze">Sledeće faze</Link>.</p>
      </div>
    </div>
  </>;
}

const UPCOMING: { t: string; d: string }[] = [
  { t: 'Pravi AI model', d: 'Menadžer i agenti trenutno rade po pravilima. Povezivanje sa AI modelom dolazi tek uz odobren budžet i zaštitu podataka.' },
  { t: 'Autonomni agenti', d: 'Režim u kome agent sam izvršava dozvoljene radnje u granicama pravila i uz hitno zaustavljanje.' },
  { t: 'Glas i telefonija', d: 'Glasovni asistent, pozivi, prepoznavanje i sinteza govora (STT/TTS, WebRTC).' },
  { t: 'Prave integracije kanala', d: 'WhatsApp, Instagram, Facebook i email — stvarno primanje i slanje poruka.' },
  { t: 'Marketing i kampanje', d: 'Planiranje i slanje kampanja, društvene mreže.' },
  { t: 'Backend, baza i nalozi', d: 'Serverski deo, produkciona baza (Postgres) i prava prijava korisnika. Kod servera već postoji u projektu, ali se u ovom demo-u ne koristi.' },
  { t: 'Plaćanja i porudžbine', d: 'Korpa, naplata i porudžbine — isključeno dok se ne odobri posebno.' },
  { t: 'Objava sajta', d: 'Objavljivanje sajta na pravoj adresi (domen, hosting).' },
];

export function UpcomingPage() {
  return <>
    <Head title="Sledeće faze" sub="Ove funkcije su planirane, ali NISU dostupne u ovoj fazi. Ovde su navedene da bi bilo jasno šta demo ne radi." />
    <div className="grid">{UPCOMING.map((x) => <div key={x.t} className="card flat">
      <div className="card-h" style={{ marginBottom: 6 }}><h3 style={{ margin: 0 }}>{x.t}</h3><Pill s="disabled">nije dostupno u ovoj fazi</Pill></div>
      <p className="small muted" style={{ margin: 0 }}>{x.d}</p></div>)}</div>
    <p className="small muted" style={{ marginTop: 14 }}>Šta radi danas: <Link to="/">Kontrolna tabla</Link> · <Link to="/menadzer">AI menadžer</Link> · <Link to="/sajt">Website Builder</Link>.</p>
  </>;
}
