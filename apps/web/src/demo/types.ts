import type { SiteDoc } from '@server/modules/sites/schema';

export type SiteType = 'service' | 'physical_store' | 'digital_store';
export type Day = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
export interface HoursRow { id: string; day: Day; open: string; close: string; closed: boolean }
export interface Profile {
  name: string; industry: string; siteType: SiteType; tagline: string; description: string;
  phone: string; email: string; address: string; city: string; hours: HoursRow[]; brandColor: string;
}
export type FactCategory = 'faq' | 'policy' | 'story' | 'brand' | 'audience' | 'note';
export interface Fact { id: string; category: FactCategory; title: string; text: string; createdAt: string; updatedAt: string }
export interface Service { id: string; name: string; description: string; priceMinor: number | null; durationMin: number | null; category: string; active: boolean }
export interface Product { id: string; name: string; description: string; priceMinor: number; category: string; kind: 'physical' | 'digital'; stock: number | null; active: boolean }
export interface SiteVersion { id: string; n: number; createdAt: string; note: string; doc: SiteDoc }
/** draft = working copy (auto-saved); base = version number the draft started from. */
export interface SiteState { draft: SiteDoc | null; base: number | null; versions: SiteVersion[] }
export type Channel = 'whatsapp' | 'instagram' | 'facebook' | 'email' | 'web';
export interface Message { id: string; from: 'customer' | 'owner'; text: string; at: string }
export type ConvStatus = 'open' | 'waiting' | 'resolved';
export interface Conversation { id: string; channel: Channel; customer: string; status: ConvStatus; unread: boolean; messages: Message[] }
export type AgentMode = 'observe' | 'recommend';
export interface AgentCfg { enabled: boolean; mode: AgentMode }
export interface LogEntry { id: string; at: string; actor: string; text: string }
export interface BizData {
  id: string; createdAt: string; profile: Profile; facts: Fact[]; services: Service[]; products: Product[]; categories: string[];
  site: SiteState; conversations: Conversation[]; agents: Record<string, AgentCfg>; decisions: Record<string, 'accepted' | 'dismissed'>;
  stopped: boolean; log: LogEntry[];
}
export type Theme = 'system' | 'light' | 'dark';
export interface DemoState { v: 1; theme: Theme; activeId: string; businesses: BizData[] }

export const SITE_TYPE_SR: Record<SiteType, string> = { service: 'Usluge', physical_store: 'Prodaja fizičkih proizvoda', digital_store: 'Digitalni proizvodi' };
export const INDUSTRY_SR: Record<string, string> = {
  beauty: 'Lepota i nega', restaurant: 'Restoran i ugostiteljstvo', repair: 'Servis i popravke', agency: 'Agencija', professional: 'Stručne usluge',
  retail_fashion: 'Prodavnica — moda', retail_electronics: 'Prodavnica — elektronika', retail_cosmetics: 'Prodavnica — kozmetika', retail_furniture: 'Prodavnica — nameštaj',
  retail_general: 'Prodavnica — ostalo', digital_education: 'Digitalno — edukacija', digital_resources: 'Digitalni resursi', hotel: 'Smeštaj', general: 'Ostalo',
};
export const FACT_CAT_SR: Record<FactCategory, { label: string; hint: string; onSite: string }> = {
  faq: { label: 'Česta pitanja', hint: 'Pitanje i odgovor koje kupci najčešće traže.', onSite: 'Sekcija „Česta pitanja" na sajtu' },
  policy: { label: 'Pravila i uslovi', hint: 'Otkazivanje, povraćaj, dostava, uslovi korišćenja.', onSite: 'Sekcija „Pravila i uslovi" na stranici Kontakt' },
  story: { label: 'Priča i vrednosti', hint: 'Šta vas izdvaja — kratki naslov i objašnjenje.', onSite: 'Sekcija „Zašto kod nas" na sajtu' },
  brand: { label: 'Brend i ton', hint: 'Kako komunicirate sa kupcima (ton, stil).', onSite: 'Koristi se u predlozima odgovora u Inbox-u' },
  audience: { label: 'Ciljna publika', hint: 'Ko su vaši kupci.', onSite: 'Koristi se u preporukama AI menadžera' },
  note: { label: 'Interne napomene', hint: 'Samo za vas — ne prikazuje se nikome.', onSite: 'Ne prikazuje se na sajtu' },
};
export const DAY_ORDER: Day[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
export const DAY_SR: Record<Day, string> = { mon: 'Ponedeljak', tue: 'Utorak', wed: 'Sreda', thu: 'Četvrtak', fri: 'Petak', sat: 'Subota', sun: 'Nedelja' };
export const CHANNEL_SR: Record<Channel, string> = { whatsapp: 'WhatsApp', instagram: 'Instagram', facebook: 'Facebook', email: 'Email', web: 'Forma na sajtu' };
export const STATUS_SR: Record<ConvStatus, string> = { open: 'Otvoren', waiting: 'Čeka kupca', resolved: 'Rešen' };
