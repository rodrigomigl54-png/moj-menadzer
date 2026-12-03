/**
 * Static demo data layer: everything lives in this browser (localStorage). No server, no network.
 * State is replaced immutably on every change, saved, and broadcast to React via useSyncExternalStore.
 */
import { useSyncExternalStore } from 'react';
import type { BizData, DemoState, LogEntry } from './types';
import { seedState, newBusiness } from './seed';
import { uid, nowIso } from './util';

export const STORAGE_KEY = 'mm-demo-v1';
const LOG_LIMIT = 200;

export { uid, nowIso };

function valid(s: any): s is DemoState {
  return s && s.v === 1 && Array.isArray(s.businesses) && s.businesses.length > 0 && typeof s.activeId === 'string'
    && s.businesses.every((b: any) => b && typeof b.id === 'string' && b.profile && Array.isArray(b.services) && Array.isArray(b.products) && b.site && Array.isArray(b.conversations));
}

let storageOk = true;
function load(): DemoState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) { const s = JSON.parse(raw); if (valid(s)) { if (!s.businesses.some((b) => b.id === s.activeId)) s.activeId = s.businesses[0].id; return s; } }
  } catch { storageOk = false; }
  return seedState();
}
let state: DemoState = load();
const subs = new Set<() => void>();
function persist() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); storageOk = true; } catch { storageOk = false; }
}
persist();

export const getState = () => state;
export const isStorageOk = () => storageOk;
export function subscribe(fn: () => void) { subs.add(fn); return () => { subs.delete(fn); }; }
function emit() { for (const f of subs) f(); }

export function useDemo(): DemoState { return useSyncExternalStore(subscribe, getState, getState); }
export function useBiz(): BizData { const s = useDemo(); return s.businesses.find((b) => b.id === s.activeId) ?? s.businesses[0]; }

/** Apply a change to a copy of the state, then save and notify. Throws (without saving) if fn throws. */
export function update(fn: (draft: DemoState) => void) {
  const next = structuredClone(state); fn(next); state = next; persist(); emit();
}
export function updateBiz(fn: (b: BizData) => void, log?: string, actor = 'Vlasnik') {
  update((s) => {
    const b = s.businesses.find((x) => x.id === s.activeId); if (!b) throw new Error('Nema aktivnog biznisa.');
    fn(b);
    if (log) addLog(b, log, actor);
  });
}
export function addLog(b: BizData, text: string, actor = 'Vlasnik') {
  const e: LogEntry = { id: uid(), at: nowIso(), actor, text };
  b.log = [e, ...b.log].slice(0, LOG_LIMIT);
}

export function setActive(id: string) { update((s) => { if (s.businesses.some((b) => b.id === id)) s.activeId = id; }); }
export function createBusiness(input: Parameters<typeof newBusiness>[0]) {
  const b = newBusiness(input);
  update((s) => { s.businesses.push(b); s.activeId = b.id; });
  return b;
}
export function deleteBusiness(id: string) {
  update((s) => {
    if (s.businesses.length <= 1) throw new Error('Mora postojati bar jedan poslovni profil.');
    s.businesses = s.businesses.filter((b) => b.id !== id);
    if (s.activeId === id) s.activeId = s.businesses[0].id;
  });
}
export function resetDemo() { state = seedState(); persist(); emit(); }
/** For tests only: replace state wholesale. */
export function __setState(s: DemoState) { state = s; persist(); emit(); }
