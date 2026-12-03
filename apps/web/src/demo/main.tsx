import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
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

function applyTheme(t: Theme) {
  const dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}

function Shell() {
  const s = useDemo(); const b = useBiz(); const loc = useLocation();
  const confirm = useConfirm(); const { push } = useToast();
  const [open, setOpen] = useState(false);
  useEffect(() => { applyTheme(s.theme); if (s.theme !== 'system') return; const m = matchMedia('(prefers-color-scheme: dark)'); const f = () => applyTheme('system'); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, [s.theme]);
  useEffect(() => { setOpen(false); window.scrollTo(0, 0); }, [loc.pathname]);
  const unread = b.conversations.filter((c) => c.unread).length;
  const recs = openRecs(b).length;
  const stop = async () => {
    if (!b.stopped) {
      if (!await confirm({ title: 'Hitno zaustavljanje', danger: true, confirm: 'Zaustavi sve agente', body: <><p>Svi agenti za „{b.profile.name}" prestaju da daju preporuke i nijedna njihova radnja ne može da se izvrši dok ponovo ne uključite rad.</p><p className="muted small">Demo režim: ovo važi samo u ovom pregledaču.</p></> })) return;
      updateBiz((x) => { x.stopped = true; }, 'Aktivirano hitno zaustavljanje svih agenata.'); push('warn', 'Hitno zaustavljanje je aktivno.');
    } else { updateBiz((x) => { x.stopped = false; }, 'Hitno zaustavljanje je isključeno — agenti ponovo rade u podešenim režimima.'); push('ok', 'Agenti ponovo rade.'); }
  };
  const nav = <>
    <div className="brand"><span className="logo" aria-hidden>MM</span><span>Moj Menadžer<small>MVP DEMO</small></span></div>
    <label className="bizswitch">Poslovni profil
      <select value={s.activeId} onChange={(e) => { setActive(e.target.value); push('info', 'Prebačeno na drugi poslovni profil.'); }} aria-label="Izbor poslovnog profila">
        {s.businesses.map((x) => <option key={x.id} value={x.id}>{x.profile.name}</option>)}
      </select></label>
    <nav className="nav" aria-label="Glavna navigacija">{NAV.map((g) => <div key={g.group}><div className="navgroup">{g.group}</div>
      {g.items.map((i) => <NavLink key={i.to} to={i.to} end={i.to === '/'}><Icon n={i.icon} /><span>{i.label}</span>
        {i.badge === 'inbox' && unread > 0 && <span className="count" aria-label={`${unread} nepročitano`}>{unread}</span>}
        {i.badge === 'recs' && recs > 0 && <span className="count" aria-label={`${recs} preporuka`}>{recs}</span>}
        {i.soon && <span className="soon">uskoro</span>}</NavLink>)}</div>)}</nav>
    <div className="sidefoot">
      <div className="gap8"><span className="small muted">Tema</span>
        <div className="seg" role="group" aria-label="Tema">{([['light', 'Svetla'], ['dark', 'Tamna'], ['system', 'Sistemska']] as [Theme, string][]).map(([k, l]) =>
          <button key={k} aria-pressed={s.theme === k} onClick={() => update((x) => { x.theme = k; })}>{l}</button>)}</div></div>
      <button className={`btn ${b.stopped ? 'sec' : 'danger'}`} onClick={stop} data-testid="estop"><Icon n={b.stopped ? 'check' : 'stop'} />{b.stopped ? 'Ponovo uključi agente' : 'Hitno zaustavi agente'}</button>
    </div></>;
  return <>
    <div className="layout">
      <aside className={`side ${open ? 'open' : ''}`} aria-label="Navigacija">{nav}</aside>
      {open && <div onClick={() => setOpen(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.35)', zIndex: 55 }} aria-hidden />}
      <div className="col">
      <div className="mmbar" role="note"><strong>MOJ MENADŽER — MVP DEMO</strong><span>Demonstraciona verzija sa sintetičkim podacima. Nije povezana sa stvarnim poslovnim sistemima.</span></div>
      {!isStorageOk() && <div className="warnbar" role="alert">Pregledač ne dozvoljava lokalno čuvanje — izmene će nestati posle osvežavanja stranice.</div>}
      {b.stopped && <div className="stopbar" role="alert"><span>HITNO ZAUSTAVLJANJE JE AKTIVNO — agenti za „{b.profile.name}" ne daju preporuke i ne mogu ništa da izvrše.</span><button className="btn sec sm" style={{ color: '#fff', borderColor: '#fff' }} onClick={stop}>Ponovo uključi</button></div>}
      <main className="main" id="main">
        <div className="mobilebar"><button className="btn sec" onClick={() => setOpen(true)} aria-label="Otvori meni"><Icon n="menu" />Meni</button><div className="brand"><span className="logo" aria-hidden>MM</span>{b.profile.name}</div></div>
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
      </main>
      </div>
    </div></>;
}

createRoot(document.getElementById('root')!).render(<StrictMode><HashRouter><ToastProvider><ConfirmProvider><Shell /></ConfirmProvider></ToastProvider></HashRouter></StrictMode>);
