import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Dropdown, TopNav, type NavEntry, type NavLeaf } from '../topnav';
import '../styles.css';
import './demo.css';
import { ToastProvider, useToast } from '../ui';
import { ConfirmProvider, Icon, useConfirm } from './components';
import { isStorageOk, setActive, update, updateBiz, useBiz, useDemo } from './store';
import { openRecs } from './recs';
import type { Theme } from './types';
import { Dashboard } from './pages/Dashboard';
import { ProfilePage } from './pages/Profile';
import { BrainPage } from './pages/Brain';
import { BuilderPage } from './pages/Builder';
import { CatalogPage } from './pages/Catalog';
import { InboxPage } from './pages/Inbox';
import { ManagerPage } from './pages/Manager';
import { SettingsPage, UpcomingPage } from './pages/Settings';

export const NAV: { group: string; items: { to: string; label: string; icon: string; badge?: 'inbox' | 'recs'; soon?: boolean }[] }[] = [
  { group: 'Pregled', items: [{ to: '/', label: 'Kontrolna tabla', icon: 'home' }, { to: '/menadzer', label: 'AI menadžer', icon: 'spark', badge: 'recs' }] },
  { group: 'Poslovanje', items: [{ to: '/profil', label: 'Poslovni profil', icon: 'user' }, { to: '/brain', label: 'Business Brain', icon: 'brain' }, { to: '/katalog', label: 'Proizvodi i usluge', icon: 'box' }] },
  { group: 'Prisustvo i kupci', items: [{ to: '/sajt', label: 'Website Builder', icon: 'globe' }, { to: '/inbox', label: 'Inbox (demo)', icon: 'inbox', badge: 'inbox' }] },
  { group: 'Ostalo', items: [{ to: '/podesavanja', label: 'Podešavanja demo-a', icon: 'gear' }, { to: '/sledece-faze', label: 'Sledeće faze', icon: 'rocket', soon: true }] },
];

const SHORT: Record<string, string> = { '/': 'Pregled', '/sajt': 'Sajt', '/inbox': 'Inbox' };
const DESC: Record<string, string> = {
  '/profil': 'Podaci o firmi, kontakt, radno vreme', '/brain': 'Sve informacije koje koriste sajt i agenti', '/katalog': 'Usluge, proizvodi, cene i zalihe',
  '/podesavanja': 'Lokalni podaci, reset, ograničenja', '/sledece-faze': 'Šta još nije dostupno',
};

function applyTheme(t: Theme) {
  const dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}

function Shell() {
  const s = useDemo(); const b = useBiz(); const loc = useLocation();
  const confirm = useConfirm(); const { push } = useToast();
  useEffect(() => { applyTheme(s.theme); if (s.theme !== 'system') return; const m = matchMedia('(prefers-color-scheme: dark)'); const f = () => applyTheme('system'); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, [s.theme]);
  useEffect(() => { window.scrollTo(0, 0); }, [loc.pathname]);
  const unread = b.conversations.filter((c) => c.unread).length;
  const recs = openRecs(b).length;
  const stop = async () => {
    if (!b.stopped) {
      if (!await confirm({ title: 'Hitno zaustavljanje', danger: true, confirm: 'Zaustavi sve agente', body: <><p>Svi agenti za „{b.profile.name}" prestaju da daju preporuke i nijedna njihova radnja ne može da se izvrši dok ponovo ne uključite rad.</p><p className="muted small">Demo režim: ovo važi samo u ovom pregledaču.</p></> })) return;
      updateBiz((x) => { x.stopped = true; }, 'Aktivirano hitno zaustavljanje svih agenata.'); push('warn', 'Hitno zaustavljanje je aktivno.');
    } else { updateBiz((x) => { x.stopped = false; }, 'Hitno zaustavljanje je isključeno — agenti ponovo rade u podešenim režimima.'); push('ok', 'Agenti ponovo rade.'); }
  };
  const leaf = (to: string): NavLeaf => {
    const i = NAV.flatMap((g) => g.items).find((x) => x.to === to)!;
    const badge = i.badge === 'inbox' ? unread : i.badge === 'recs' ? recs : 0;
    return { to: i.to, label: i.label, short: SHORT[i.to], icon: i.icon, end: i.to === '/', soon: i.soon, desc: DESC[i.to], badge, badgeLabel: i.badge === 'inbox' ? `${badge} nepročitano` : `${badge} preporuka` };
  };
  const items: NavEntry[] = [leaf('/'), leaf('/menadzer'), { label: 'Poslovanje', icon: 'box', children: [leaf('/profil'), leaf('/brain'), leaf('/katalog')] }, leaf('/sajt'), leaf('/inbox')];
  const bizSelect = <label className="bizswitch"><span className="sr">Poslovni profil</span><Icon n="swap" size={16} />
    <select value={s.activeId} onChange={(e) => { setActive(e.target.value); push('info', 'Prebačeno na drugi poslovni profil.'); }} aria-label="Izbor poslovnog profila">
      {s.businesses.map((x) => <option key={x.id} value={x.id}>{x.profile.name}</option>)}
    </select></label>;
  const theme = <div className="seg" role="group" aria-label="Tema">{([['light', 'Svetla', 'sun'], ['dark', 'Tamna', 'moon'], ['system', 'Sistemska', 'monitor']] as [Theme, string, string][]).map(([k, l, ic]) =>
    <button key={k} aria-pressed={s.theme === k} onClick={() => update((x) => { x.theme = k; })}><Icon n={ic} size={15} />{l}</button>)}</div>;
  const more = (close?: () => void) => <>
    {[leaf('/podesavanja'), leaf('/sledece-faze')].map((l) => <NavLink key={l.to} to={l.to} onClick={close} className={({ isActive }) => `tn-link${isActive ? ' active' : ''}`}><Icon n={l.icon} size={17} /><span className="tn-txt">{l.label}<small>{l.desc}</small></span>{l.soon && <span className="tn-soon">uskoro</span>}</NavLink>)}
    <hr /><div className="tn-sec">Tema{theme}</div></>;
  const estop = <button className={`btn ${b.stopped ? 'sec' : 'danger'} sm`} onClick={stop} data-testid="estop" title={b.stopped ? 'Ponovo uključi agente' : 'Hitno zaustavi sve agente'} aria-label={b.stopped ? 'Ponovo uključi agente' : 'Hitno zaustavi agente'}><Icon n={b.stopped ? 'check' : 'stop'} size={16} /><span className="tn-txt-sm">{b.stopped ? 'Uključi agente' : 'Zaustavi agente'}</span></button>;
  return <>
    <div className="mmbar" role="note"><strong>MOJ MENADŽER — MVP DEMO</strong><span>Demonstraciona verzija sa sintetičkim podacima. Nije povezana sa stvarnim poslovnim sistemima.</span></div>
    <TopNav brand={<NavLink to="/" className="brand" aria-label="Moj Menadžer — kontrolna tabla"><span className="logo" aria-hidden>MM</span></NavLink>}
      context={bizSelect} items={items}
      utilities={<>{estop}<Dropdown label={<span className="sr">Više</span>} icon="gear" align="end" buttonLabel="Podešavanja i tema" className="tn-more">{(close) => more(close)}</Dropdown></>}
      panelExtra={<>{[leaf('/podesavanja'), leaf('/sledece-faze')].map((l) => <NavLink key={l.to} to={l.to} className="tn-link"><Icon n={l.icon} size={17} />{l.label}</NavLink>)}<span className="small muted">Tema</span>{theme}</>} />
    {!isStorageOk() && <div className="warnbar" role="alert">Pregledač ne dozvoljava lokalno čuvanje — izmene će nestati posle osvežavanja stranice.</div>}
    {b.stopped && <div className="stopbar" role="alert"><span>HITNO ZAUSTAVLJANJE JE AKTIVNO — agenti za „{b.profile.name}" ne daju preporuke i ne mogu ništa da izvrše.</span><button className="btn sec sm" style={{ color: '#fff', borderColor: '#fff' }} onClick={stop}>Ponovo uključi</button></div>}
    <main className="shell-main" id="main">
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/profil" element={<ProfilePage />} />
        <Route path="/brain" element={<BrainPage />} />
        <Route path="/katalog" element={<CatalogPage />} />
        <Route path="/sajt" element={<BuilderPage />} />
        <Route path="/inbox" element={<InboxPage />} />
        <Route path="/menadzer" element={<ManagerPage />} />
        <Route path="/podesavanja" element={<SettingsPage />} />
        <Route path="/sledece-faze" element={<UpcomingPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </main></>;
}

createRoot(document.getElementById('root')!).render(<StrictMode><HashRouter><ToastProvider><ConfirmProvider><Shell /></ConfirmProvider></ToastProvider></HashRouter></StrictMode>);
