import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

const P: Record<string, string> = {
  home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-8 9a8 8 0 0 1 16 0',
  brain: 'M9 3a3 3 0 0 0-3 3v.2A3 3 0 0 0 4 9v1a3 3 0 0 0 1 5.2V16a3 3 0 0 0 3 3h1zM15 3a3 3 0 0 1 3 3v.2A3 3 0 0 1 20 9v1a3 3 0 0 1-1 5.2V16a3 3 0 0 1-3 3h-1zM9 3v16M15 3v16',
  globe: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9c-2.5-2.5-3.8-5.5-3.8-9S9.5 5.5 12 3z',
  box: 'M21 8 12 3 3 8v8l9 5 9-5zM3 8l9 5 9-5M12 13v8',
  inbox: 'M4 4h16v16H4zM4 14h4l2 3h4l2-3h4',
  spark: 'M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2',
  plus: 'M12 5v14M5 12h14', edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4', trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  stop: 'M6 6h12v12H6z', check: 'M5 12l5 5L20 7', x: 'M6 6l12 12M18 6 6 18', alert: 'M12 3 2 20h20zM12 10v4M12 17h.01',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5M12 8h.01', menu: 'M4 6h16M4 12h16M4 18h16', search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4',
  layers: 'M12 3 3 8l9 5 9-5zM3 13l9 5 9-5', undo: 'M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3', eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  monitor: 'M3 4h18v12H3zM8 20h8M12 16v4', tablet: 'M6 3h12v18H6zM11 18h2', phone: 'M8 3h8v18H8zM11 18h2', send: 'M3 11 21 3l-8 18-2-8z',
  shield: 'M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z', clockfast: 'M12 8v4l2 2M5 3l-2 2M19 3l2 2M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16z', up: 'M12 19V5M5 12l7-7 7 7', down: 'M12 5v14M5 12l7 7 7-7',
  rocket: 'M5 15c-1.5 1.5-2 5-2 5s3.5-.5 5-2M9 15l-3-3c1-4 4-8 11-9-1 7-5 10-9 11zM14 10a1 1 0 1 0 0-2 1 1 0 0 0 0 2z',
};
export function Icon({ n, size = 18, label }: { n: keyof typeof P | string; size?: number; label?: string }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden={label ? undefined : true} role={label ? 'img' : undefined} aria-label={label}><path d={P[n] ?? P.info} /></svg>;
}

export function Modal({ title, onClose, children, footer, wide }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const first = ref.current?.querySelector<HTMLElement>('input,select,textarea,button:not([data-close])');
    (first ?? ref.current)?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('keydown', key); prev?.focus?.(); };
  }, []);
  return <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <div className={`modal${wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-label={title} ref={ref} tabIndex={-1}>
      <header><h2>{title}</h2><button className="iconbtn" data-close onClick={onClose} aria-label="Zatvori"><Icon n="x" /></button></header>
      <div className="mb">{children}</div>
      {footer && <footer>{footer}</footer>}
    </div></div>;
}

type ConfirmOpts = { title: string; body: ReactNode; confirm?: string; danger?: boolean };
const ConfirmCtx = createContext<(o: ConfirmOpts) => Promise<boolean>>(async () => false);
export const useConfirm = () => useContext(ConfirmCtx);
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [st, setSt] = useState<(ConfirmOpts & { resolve: (v: boolean) => void }) | null>(null);
  const ask = useCallback((o: ConfirmOpts) => new Promise<boolean>((resolve) => setSt({ ...o, resolve })), []);
  const done = (v: boolean) => { st?.resolve(v); setSt(null); };
  return <ConfirmCtx.Provider value={ask}>{children}
    {st && <Modal title={st.title} onClose={() => done(false)} footer={<><button className="btn sec" onClick={() => done(false)}>Otkaži</button><button className={`btn${st.danger ? ' danger' : ''}`} onClick={() => done(true)} data-confirm>{st.confirm ?? 'Potvrdi'}</button></>}>
      <div className="gap8">{st.body}</div></Modal>}
  </ConfirmCtx.Provider>;
}

export function EmptyState({ icon = 'info', title, text, action }: { icon?: string; title: string; text?: ReactNode; action?: ReactNode }) {
  return <div className="empty"><Icon n={icon} size={34} /><h3>{title}</h3>{text && <p style={{ margin: 0, maxWidth: 440 }}>{text}</p>}{action}</div>;
}

export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: ReactNode }) {
  return <label className={`f${error ? ' err' : ''}`}><span>{label}{hint && <span className="hint"> — {hint}</span>}</span>{children}{error && <span className="ferr" role="alert">{error}</span>}</label>;
}

export function Head({ title, sub, actions, crumb }: { title: string; sub?: ReactNode; actions?: ReactNode; crumb?: string }) {
  return <div className="top"><div>{crumb && <div className="crumb">{crumb}</div>}<h1>{title}</h1>{sub && <p className="muted" style={{ margin: 0, maxWidth: 760 }}>{sub}</p>}</div>{actions && <div className="row">{actions}</div>}</div>;
}
