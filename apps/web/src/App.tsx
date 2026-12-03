import { useEffect, useState, type FormEvent } from 'react';
import { NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { api } from './api';
import { BizCtx, type Biz, type Me } from './ctx';
import { useToast, ErrorBox } from './ui';
import { Dashboard } from './pages/Dashboard';
import { Manager } from './pages/Manager';
import { Approvals } from './pages/Approvals';
import { Inbox } from './pages/Inbox';
import { Customers } from './pages/Customers';
import { Website } from './pages/Website';
import { Store } from './pages/Store';
import { Marketing } from './pages/Marketing';
import { Brain } from './pages/Brain';
import { Automations } from './pages/Automations';
import { Learning } from './pages/Learning';
import { Agents } from './pages/Agents';
import { Integrations } from './pages/Integrations';
import { Models } from './pages/Models';
import { Settings } from './pages/Settings';

export const NAV: { group: string; items: { path: string; label: string; key: string }[] }[] = [
  { group: 'Pregled', items: [{ path: '', label: 'Kontrolna tabla', key: 'dashboard' }, { path: 'menadzer', label: 'AI menadžer', key: 'manager' }, { path: 'odobrenja', label: 'Odobrenja i zadaci', key: 'approvals' }] },
  { group: 'Kupci', items: [{ path: 'inbox', label: 'Inbox', key: 'inbox' }, { path: 'kupci', label: 'Kupci', key: 'customers' }, { path: 'marketing', label: 'Marketing i mreže', key: 'marketing' }] },
  { group: 'Prodaja i prisustvo', items: [{ path: 'sajt', label: 'Sajt (Website Builder)', key: 'website' }, { path: 'prodavnica', label: 'Prodavnica', key: 'commerce' }] },
  { group: 'Znanje i automatizacija', items: [{ path: 'brain', label: 'Business Brain', key: 'brain' }, { path: 'automatizacije', label: 'Automatizacije', key: 'automations' }, { path: 'ucenje', label: 'Učenje', key: 'learning' }] },
  { group: 'Kontrola', items: [{ path: 'agenti', label: 'Agenti', key: 'agents' }, { path: 'integracije', label: 'Integracije', key: 'integrations' }, { path: 'modeli', label: 'AI modeli i glas', key: 'models' }, { path: 'podesavanja', label: 'Bezbednost i podešavanja', key: 'settings' }] },
];
export const sectionPath = (key: string) => NAV.flatMap((g) => g.items).find((i) => i.key === key)?.path ?? '';

function applyTheme(t: string) {
  const dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}

function PreviewBanner() {
  const [h, setH] = useState<{ mode?: string } | null>(null);
  useEffect(() => { fetch('/api/health').then((r) => r.json()).then(setH).catch(() => {}); }, []);
  if (h?.mode !== 'online-preview') return null;
  return <div className="demobar" role="note">DEMO / ONLINE PREGLED — samo sintetički podaci. Kanali, plaćanja i objave su simulirani; ništa se ne šalje stvarnim kupcima.</div>;
}

export function App() {
  return <><PreviewBanner /><AppInner /></>;
}

function AppInner() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const loadMe = () => api<Me>('/api/auth/me').then((m) => { setMe(m); applyTheme(m.theme); }).catch(() => setMe(null));
  useEffect(() => { applyTheme('system'); loadMe(); }, []);
  if (me === undefined) return <p className="muted" style={{ padding: 20 }}>Učitavanje…</p>;
  if (!me) return <Login onDone={loadMe} />;
  return <Routes><Route path="/" element={<BizPicker me={me} />} /><Route path="/b/:bizId/*" element={<Shell me={me} refreshMe={loadMe} />} /><Route path="*" element={<Navigate to="/" />} /></Routes>;
}

function Login({ onDone }: { onDone: () => void }) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [err, setErr] = useState<string | null>(null);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setErr(null);
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    try { await api(`/api/auth/${mode}`, { body: mode === 'login' ? { email: f.email, password: f.password } : f }); onDone(); } catch (x) { setErr((x as Error).message); }
  };
  return <main style={{ maxWidth: 420, margin: '8vh auto', padding: 16 }}>
    <div className="brand"><span className="logo" aria-hidden>MM</span> Moj Menadžer</div>
    <div className="card"><h1>{mode === 'login' ? 'Prijava' : 'Novi nalog'}</h1>
      <form onSubmit={submit} style={{ display: 'grid', gap: 12 }}>
        {mode === 'register' && <label className="f">Ime<input name="displayName" required maxLength={120} autoComplete="name" /></label>}
        <label className="f">Email<input name="email" type="email" required autoComplete="email" /></label>
        <label className="f">Lozinka<input name="password" type="password" required minLength={mode === 'register' ? 10 : 1} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} /></label>
        <ErrorBox error={err} />
        <button className="btn" type="submit">{mode === 'login' ? 'Prijavi se' : 'Napravi nalog'}</button>
      </form>
      <p className="small"><button className="btn sec sm" onClick={() => setMode(mode === 'login' ? 'register' : 'login')}>{mode === 'login' ? 'Nemate nalog? Registracija' : 'Već imate nalog? Prijava'}</button></p>
      <p className="small muted">Lokalni MVP. Demo nalog je opisan u README-u (sintetički podaci).</p>
    </div></main>;
}

const INDUSTRY_SR: Record<string, string> = { beauty: 'Lepota i nega', restaurant: 'Restoran / ugostiteljstvo', repair: 'Servis i popravke', agency: 'Agencija', professional: 'Stručne usluge', retail_fashion: 'Prodavnica — moda', retail_electronics: 'Prodavnica — elektronika', retail_cosmetics: 'Prodavnica — kozmetika', retail_furniture: 'Prodavnica — nameštaj', retail_general: 'Prodavnica — ostalo', digital_education: 'Digitalno — edukacija', digital_resources: 'Digitalni resursi', hotel: 'Smeštaj', general: 'Ostalo' };
const MODE_SR: Record<string, string> = { service: 'Uslužni biznis', physical_retail: 'Fizička prodaja', digital_products: 'Digitalni proizvodi', hospitality: 'Ugostiteljstvo', professional: 'Stručne usluge', custom: 'Drugo' };

function BizPicker({ me }: { me: Me }) {
  const [list, setList] = useState<Biz[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const nav = useNavigate();
  useEffect(() => { api<Biz[]>('/api/businesses').then((l) => { setList(l); if (l.length === 1) nav(`/b/${l[0].id}`); }).catch((e) => setErr(e.message)); }, []);
  const create = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const f = new FormData(e.currentTarget);
    try { const b = await api<Biz>('/api/businesses', { body: { name: f.get('name'), industry: f.get('industry'), modes: [f.get('mode')] } }); nav(`/b/${b.id}/brain?onboarding=1`); } catch (x) { setErr((x as Error).message); }
  };
  return <main style={{ maxWidth: 720, margin: '6vh auto', padding: 16 }}>
    <div className="top"><div className="brand"><span className="logo" aria-hidden>MM</span> Moj Menadžer</div><button className="btn sec" onClick={() => api('/api/auth/logout', { method: 'POST' }).then(() => location.reload())}>Odjava</button></div>
    <h1>Zdravo, {me.displayName}</h1><ErrorBox error={err} />
    <div className="grid">{list?.map((b) => <button key={b.id} className="card" style={{ textAlign: 'left', cursor: 'pointer' }} onClick={() => nav(`/b/${b.id}`)}><h2>{b.name}</h2><p className="muted small">{INDUSTRY_SR[b.industry] ?? b.industry}</p>{b.emergency_stop && <span className="pill err">hitno zaustavljanje</span>}</button>)}</div>
    <div className="card" style={{ marginTop: 16 }}><h2>Novi biznis</h2>
      <form onSubmit={create} className="row" style={{ alignItems: 'end' }}>
        <label className="f">Naziv<input name="name" required minLength={2} maxLength={160} /></label>
        <label className="f">Delatnost<select name="industry">{Object.entries(INDUSTRY_SR).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label className="f">Tip<select name="mode">{Object.entries(MODE_SR).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <button className="btn" type="submit">Napravi</button>
      </form></div></main>;
}

function Shell({ me, refreshMe }: { me: Me; refreshMe: () => void }) {
  const loc = useLocation(); const nav = useNavigate(); const { push } = useToast();
  const bizId = loc.pathname.split('/')[2];
  const [biz, setBiz] = useState<Biz | null>(null);
  const [counts, setCounts] = useState<{ approvals: number; inbox: number }>({ approvals: 0, inbox: 0 });
  const [open, setOpen] = useState(false);
  const base = `/api/b/${bizId}`;
  const refresh = () => {
    api<Biz>(base).then(setBiz).catch(() => nav('/'));
    api<any>(`${base}/reports/overview`).then((o) => setCounts({ approvals: o.approvalsPending, inbox: o.inbox.waiting_owner })).catch(() => {});
  };
  useEffect(() => { refresh(); const t = setInterval(refresh, 15000); return () => clearInterval(t); }, [bizId]);
  useEffect(() => { setOpen(false); }, [loc.pathname]);
  if (!biz) return <p className="muted" style={{ padding: 20 }}>Učitavanje…</p>;
  const setTheme = async (t: string) => { await api('/api/auth/preferences', { method: 'PATCH', body: { theme: t } }); applyTheme(t); refreshMe(); };
  const stop = async () => { if (!confirm('Aktivirati HITNO ZAUSTAVLJANJE? Svi agenti, automatizacije i spoljne radnje biće blokirani.')) return; await api(`${base}/emergency-stop`, { body: { active: true } }); push('warn', 'Hitno zaustavljanje je aktivno.'); refresh(); };
  return <BizCtx.Provider value={{ biz, base, refresh, me, refreshMe }}>
    {biz.emergency_stop && <div className="stopbar" role="alert"><span>HITNO ZAUSTAVLJANJE JE AKTIVNO — agenti, automatizacije i spoljne radnje su blokirani.</span><NavLink className="btn sec sm" style={{ color: '#fff', borderColor: '#fff' }} to={`/b/${bizId}/podesavanja`}>Upravljaj</NavLink></div>}
    <div className="layout">
      <aside className={`side ${open ? 'open' : ''}`} aria-label="Navigacija">
        <div className="brand"><span className="logo" aria-hidden>MM</span> Moj Menadžer</div>
        <NavLink to="/" className="small">⇄ {biz.name}</NavLink>
        <nav className="nav">{NAV.map((g) => <div key={g.group}><div className="navgroup">{g.group}</div>{g.items.map((i) =>
          <NavLink key={i.key} end={i.path === ''} to={`/b/${bizId}/${i.path}`}><span>{i.label}</span>{i.key === 'approvals' && counts.approvals > 0 && <span className="count" aria-label={`${counts.approvals} na čekanju`}>{counts.approvals}</span>}{i.key === 'inbox' && counts.inbox > 0 && <span className="count">{counts.inbox}</span>}</NavLink>)}</div>)}</nav>
        <div style={{ marginTop: 16, display: 'grid', gap: 8 }}>
          <label className="f small">Tema<select value={me.theme} onChange={(e) => setTheme(e.target.value)}><option value="system">Sistemska</option><option value="light">Svetla</option><option value="dark">Tamna</option></select></label>
          {!biz.emergency_stop && <button className="btn danger" onClick={stop}>■ Hitno zaustavi</button>}
          <button className="btn sec" onClick={() => api('/api/auth/logout', { method: 'POST' }).then(() => location.assign('/'))}>Odjava</button>
        </div>
      </aside>
      <main className="main" id="main">
        <button className="btn sec hamb" onClick={() => setOpen(true)} aria-label="Otvori meni" style={{ marginBottom: 10 }}>☰ Meni</button>
        {open && <div onClick={() => setOpen(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.35)', zIndex: 50 }} aria-hidden />}
        <Routes>
          <Route path="" element={<Dashboard />} /><Route path="menadzer" element={<Manager />} /><Route path="odobrenja" element={<Approvals />} />
          <Route path="inbox" element={<Inbox />} /><Route path="kupci" element={<Customers />} /><Route path="marketing" element={<Marketing />} />
          <Route path="sajt" element={<Website />} /><Route path="prodavnica" element={<Store />} /><Route path="brain" element={<Brain />} />
          <Route path="automatizacije" element={<Automations />} /><Route path="ucenje" element={<Learning />} /><Route path="agenti" element={<Agents />} />
          <Route path="integracije" element={<Integrations />} /><Route path="modeli" element={<Models />} /><Route path="podesavanja" element={<Settings />} />
          <Route path="*" element={<Navigate to="" />} />
        </Routes>
      </main>
    </div></BizCtx.Provider>;
}
