import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api } from './api';

export type Outcome = { status: string; summary: string; reasons?: { code: string; message: string }[] };
type Toast = { id: number; kind: 'ok' | 'warn' | 'err' | 'info'; text: string };
const ToastCtx = createContext<{ push: (kind: Toast['kind'], text: string) => void; outcome: (o: Outcome | any) => void }>({ push: () => {}, outcome: () => {} });
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((kind: Toast['kind'], text: string) => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x, { id, kind, text }]);
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), kind === 'err' ? 9000 : 6000);
  }, []);
  const outcome = useCallback((o: any) => {
    if (!o) return;
    if (o.status) push(o.status === 'succeeded' ? 'ok' : o.status === 'needs_approval' ? 'warn' : o.status === 'denied' || o.status === 'failed' ? 'err' : 'info', o.summary ?? o.status);
    else push('ok', 'Sačuvano.');
  }, [push]);
  return <ToastCtx.Provider value={{ push, outcome }}>{children}<div className="toast" role="status" aria-live="polite">{items.map((t) => <div key={t.id} className={`notice ${t.kind}`}>{t.text}</div>)}</div></ToastCtx.Provider>;
}

/** Fetch hook with reload. */
export function useApi<T = any>(path: string | null, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const load = useCallback(async () => {
    if (!path) return;
    setLoading(true); setError(null);
    try { setData(await api<T>(path)); } catch (e) { setError((e as Error).message); } finally { setLoading(false); }
  }, [path]);
  useEffect(() => { load(); }, [load, ...deps]);
  return { data, error, loading, reload: load, setData };
}

/** Run a mutating call, show its outcome, then reload. */
export function useAction() {
  const { outcome, push } = useToast();
  const [busy, setBusy] = useState(false);
  const run = useCallback(async (fn: () => Promise<any>, after?: () => void) => {
    setBusy(true);
    try { const r = await fn(); outcome(r); after?.(); return r; } catch (e) { push('err', (e as Error).message); } finally { setBusy(false); }
  }, [outcome, push]);
  return { run, busy };
}

export const Loading = () => <p className="muted" role="status">Učitavanje…</p>;
export const ErrorBox = ({ error }: { error: string | null }) => error ? <div className="notice err" role="alert">{error}</div> : null;
export const Empty = ({ children }: { children: ReactNode }) => <p className="muted">{children}</p>;
export function Pill({ s, children }: { s?: string; children?: ReactNode }) {
  const map: Record<string, string> = { succeeded: 'ok', delivered: 'ok', confirmed: 'ok', enabled: 'ok', paid: 'ok', fulfilled: 'ok', validated: 'ok', active: 'ok', published_simulated: 'ok', completed_simulated: 'ok', active_local: 'ok', connected_simulated: 'info',
    needs_approval: 'warn', unverified: 'warn', proposed: 'warn', queued: 'warn', pending: 'warn', awaiting_payment: 'warn', waiting_owner: 'warn', candidate: 'warn', observation: 'info', pending_approval: 'warn',
    denied: 'err', failed: 'err', blocked: 'err', rejected: 'err', cancelled: 'err', payment_failed: 'err', critical: 'err', disabled: 'err', warning: 'warn', high: 'err', medium: 'warn', low: 'info' };
  return <span className={`pill ${map[s ?? ''] ?? ''}`}>{children ?? s}</span>;
}
export function Section({ title, sub, actions, children }: { title: string; sub?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return <><div className="top"><div><h1>{title}</h1>{sub && <p className="muted" style={{ margin: 0 }}>{sub}</p>}</div><div className="row">{actions}</div></div>{children}</>;
}
export const STATUS_SR: Record<string, string> = { succeeded: 'izvršeno', unverified: 'nepotvrđeno', needs_approval: 'čeka odobrenje', denied: 'odbijeno', failed: 'neuspešno', rejected: 'odbio vlasnik', cancelled: 'otkazano', expired: 'isteklo', approved: 'odobreno', executing: 'u toku' };
