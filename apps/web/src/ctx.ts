import { createContext, useContext } from 'react';
export interface Biz { id: string; name: string; slug: string; industry: string; modes: string[]; emergency_stop: boolean; settings?: any; region?: any }
export interface Me { id: string; email: string; displayName: string; theme: 'light' | 'dark' | 'system'; recentAuth: boolean }
export const BizCtx = createContext<{ biz: Biz; base: string; refresh: () => void; me: Me; refreshMe: () => void }>(null as any);
export const useBiz = () => useContext(BizCtx);
