export class ApiError extends Error { constructor(public status: number, public code: string, message: string, public details?: unknown) { super(message); } }

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; form?: FormData } = {}): Promise<T> {
  const method = opts.method ?? (opts.body !== undefined || opts.form ? 'POST' : 'GET');
  const headers: Record<string, string> = {};
  if (method !== 'GET') headers['x-mm-csrf'] = '1';
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  const r = await fetch(path, { method, headers, credentials: 'same-origin', body: opts.form ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined) });
  const ct = r.headers.get('content-type') ?? '';
  const data = ct.includes('json') ? await r.json() : await r.text();
  if (!r.ok) throw new ApiError(r.status, data?.error ?? 'error', data?.message ?? `Greška ${r.status}`, data?.details);
  return data as T;
}

export const money = (minor: number | string | null | undefined, cur = 'RSD') => new Intl.NumberFormat('sr-Latn-RS', { style: 'currency', currency: cur }).format(Number(minor ?? 0) / 100);
export const dt = (s: string | null | undefined) => (s ? new Date(s).toLocaleString('sr-Latn-RS', { dateStyle: 'short', timeStyle: 'short' }) : '—');
export const parseMoney = (s: string) => { const n = Number(String(s).replace(/\./g, '').replace(',', '.')); return Number.isFinite(n) ? Math.round(n * 100) : NaN; };
