import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

import { Icon } from '../icons';
export { Icon };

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
