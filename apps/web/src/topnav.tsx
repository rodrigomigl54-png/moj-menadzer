/**
 * Centered horizontal top navigation (application shell) — shared by the owner app and the static demo.
 *
 *  ┌ brand + context ──────── [ primary nav, centered ] ──────── utilities ┐
 *  └──────────────────────────── centered content below ───────────────────┘
 *
 * - Primary items are links or groups (disclosure dropdowns: click to open, Esc / outside click / navigation closes).
 * - Below the `compact` breakpoint (CSS, 1100px) the centered nav is replaced by a "Meni" button that opens a
 *   full-width panel listing every section, grouped, plus the context and utility controls.
 * - Every route stays reachable; nothing is hidden behind hover-only interactions.
 */
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { NavLink, matchPath, useLocation } from 'react-router-dom';
import { Icon } from './icons';
import './topnav.css';

export interface NavLeaf { to: string; label: string; /** shorter label for the top bar (full label stays in menus, tooltips and the mobile panel) */ short?: string; icon: string; end?: boolean; badge?: number; badgeLabel?: string; desc?: string; soon?: boolean }
export interface NavGroup { label: string; icon: string; children: NavLeaf[] }
export type NavEntry = NavLeaf | NavGroup;
const isGroup = (e: NavEntry): e is NavGroup => 'children' in e;

function useActive() {
  const { pathname } = useLocation();
  return (l: NavLeaf) => !!matchPath({ path: l.to, end: l.end ?? false }, pathname);
}

function Badge({ n, label }: { n?: number; label?: string }) {
  return n ? <span className="tn-badge" aria-label={label ?? String(n)}>{n}</span> : null;
}

function Leaf({ l, onGo, rich, top }: { l: NavLeaf; onGo?: () => void; rich?: boolean; top?: boolean }) {
  const text = top && l.short ? l.short : l.label;
  return <NavLink to={l.to} end={l.end} onClick={onGo} title={text !== l.label ? l.label : undefined} aria-label={text !== l.label ? l.label : undefined} className={({ isActive }) => `tn-link${isActive ? ' active' : ''}`}>
    <Icon n={l.icon} size={17} /><span className="tn-txt">{text}{rich && l.desc && <small>{l.desc}</small>}</span>
    <Badge n={l.badge} label={l.badgeLabel} />{l.soon && <span className="tn-soon">uskoro</span>}
  </NavLink>;
}

/** Disclosure dropdown used for nav groups and for the utility/account menu. */
export function Dropdown({ label, icon, children, align = 'start', active, badge, className = '', buttonLabel }: {
  label: ReactNode; icon?: string; children: ReactNode | ((close: () => void) => ReactNode); align?: 'start' | 'end'; active?: boolean; badge?: number; className?: string; buttonLabel?: string;
}) {
  const [open, setOpen] = useState(false); const ref = useRef<HTMLDivElement>(null); const id = useId(); const { pathname } = useLocation();
  useEffect(() => { setOpen(false); }, [pathname]);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); (ref.current?.querySelector('button') as HTMLButtonElement | null)?.focus(); } };
    document.addEventListener('mousedown', down); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key); };
  }, [open]);
  const close = () => setOpen(false);
  return <div className={`tn-dd ${className}`} ref={ref}>
    <button type="button" className={`tn-link tn-ddbtn${active ? ' active' : ''}${open ? ' open' : ''}`} aria-expanded={open} aria-controls={id} aria-label={buttonLabel} onClick={() => setOpen(!open)}>
      {icon && <Icon n={icon} size={17} />}<span className="tn-txt">{label}</span><Badge n={badge} /><Icon n="chevron" size={15} />
    </button>
    <div id={id} className={`tn-menu ${align}`} hidden={!open}>{typeof children === 'function' ? children(close) : children}</div>
  </div>;
}

/** Natural width of a flex row: its visible children plus gaps (open dropdown menus are absolutely positioned and ignored). */
function contentWidth(el: HTMLElement | null): number {
  if (!el) return 0;
  const kids = [...el.children].map((c) => (c as HTMLElement).getBoundingClientRect().width).filter((w) => w > 0);
  return kids.reduce((a, b) => a + b, 0) + Math.max(0, kids.length - 1) * (parseFloat(getComputedStyle(el).columnGap) || 0);
}

export function TopNav({ brand, context, items, utilities, panelExtra, label = 'Glavna navigacija' }: {
  brand: ReactNode; context?: ReactNode; items: NavEntry[]; utilities?: ReactNode; panelExtra?: ReactNode; label?: string;
}) {
  const [open, setOpen] = useState(false); const { pathname } = useLocation(); const active = useActive();
  const [compact, setCompact] = useState(false); const need = useRef(0);
  const inRef = useRef<HTMLDivElement>(null); const lRef = useRef<HTMLDivElement>(null); const navRef = useRef<HTMLElement>(null); const rRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = inRef.current; if (!el) return;
    const measure = () => {
      const cs = getComputedStyle(el); const avail = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      if (!el.classList.contains('compact-x')) {
        const side = Math.max(contentWidth(lRef.current), contentWidth(rRef.current));
        need.current = contentWidth(navRef.current) + 2 * side + 2 * parseFloat(cs.columnGap || '16');
      }
      setCompact(avail < need.current);
    };
    const ro = new ResizeObserver(measure); ro.observe(el); measure();
    return () => ro.disconnect();
  });
  useEffect(() => { setOpen(false); }, [pathname]);
  useEffect(() => { if (!open) return; const k = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false); document.addEventListener('keydown', k); return () => document.removeEventListener('keydown', k); }, [open]);
  return <header className={`tn${compact ? ' compact' : ''}`}>
    <div className={`tn-in${compact ? ' compact-x' : ''}`} ref={inRef}>
      <div className="tn-l" ref={lRef}>{brand}{context && <div className="tn-ctx">{context}</div>}</div>
      <nav className="tn-nav" aria-label={label} ref={navRef}>
        {items.map((e) => isGroup(e)
          ? <Dropdown key={e.label} label={e.label} icon={e.icon} active={e.children.some(active)} badge={e.children.reduce((s, c) => s + (c.badge ?? 0), 0)}>
              {(close) => e.children.map((c) => <Leaf key={c.to} l={c} rich onGo={close} />)}
            </Dropdown>
          : <Leaf key={e.to} l={e} top />)}
      </nav>
      <div className="tn-r" ref={rRef}>
        <div className="tn-util">{utilities}</div>
        <button type="button" className="btn sec tn-menubtn" aria-expanded={open} aria-controls="tn-panel" onClick={() => setOpen(!open)}><Icon n={open ? 'x' : 'menu'} />Meni</button>
      </div>
    </div>
    {open && <div id="tn-panel" className="tn-panel">
      <nav aria-label={`${label} (meni)`} className="tn-panel-in">
        {context && <div className="tn-panel-ctx">{context}</div>}
        <div className="tn-panel-grid">
          <div className="tn-pgroup"><div className="tn-pgh">Glavno</div>{items.filter((e) => !isGroup(e)).map((e) => <Leaf key={(e as NavLeaf).to} l={e as NavLeaf} onGo={() => setOpen(false)} />)}</div>
          {items.filter(isGroup).map((g) => <div key={g.label} className="tn-pgroup"><div className="tn-pgh">{g.label}</div>{g.children.map((c) => <Leaf key={c.to} l={c} onGo={() => setOpen(false)} />)}</div>)}
        </div>
        {panelExtra && <div className="tn-panel-extra">{panelExtra}</div>}
      </nav>
    </div>}
  </header>;
}
