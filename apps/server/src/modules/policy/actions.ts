/** Catalogue of every state-changing action type. The policy engine refuses unknown types. */
export type Risk = 'low' | 'medium' | 'high' | 'critical';
export interface ActionDef {
  category: 'communication' | 'website' | 'commerce' | 'finance' | 'customers' | 'knowledge' | 'automation' | 'social' | 'marketing' | 'system';
  risk: Risk;
  /** Always needs explicit owner approval when requested by an agent/automation. */
  hardApproval?: boolean;
  /** Draft/recommendation-like: allowed for agents at "recommend" autonomy. */
  nonConsequential?: boolean;
  /** Leaves the platform (sends, publishes) — blocked by emergency stop even for the owner. */
  external?: boolean;
  /** Can never be executed by an agent or automation in the MVP, even with approval flows. */
  ownerOnly?: boolean;
  /** Integration key whose enabled flag gates this action (resolved from params.channel/platform). */
  integrationParam?: string;
  sr: string;
}

export const ACTIONS: Record<string, ActionDef> = {
  'task.create':            { category: 'system', risk: 'low', nonConsequential: true, sr: 'Kreiranje zadatka/izveštaja' },
  'message.send':           { category: 'communication', risk: 'medium', external: true, integrationParam: 'channel', sr: 'Slanje poruke kupcu' },
  'message.campaign_send':  { category: 'communication', risk: 'high', hardApproval: true, external: true, integrationParam: 'channel', sr: 'Grupno slanje poruka' },
  'site.draft.create':      { category: 'website', risk: 'low', nonConsequential: true, sr: 'Kreiranje nacrta sajta' },
  'site.patch':             { category: 'website', risk: 'low', nonConsequential: true, sr: 'Izmena nacrta sajta' },
  'site.rollback':          { category: 'website', risk: 'medium', nonConsequential: true, sr: 'Vraćanje prethodne verzije u nacrt' },
  'site.publish':           { category: 'website', risk: 'high', hardApproval: true, external: true, sr: 'Objavljivanje sajta (lokalna simulacija)' },
  'product.upsert':         { category: 'commerce', risk: 'medium', sr: 'Dodavanje/izmena proizvoda' },
  'product.price_change':   { category: 'commerce', risk: 'high', hardApproval: true, sr: 'Promena cene proizvoda' },
  'inventory.adjust':       { category: 'commerce', risk: 'medium', sr: 'Korekcija zaliha' },
  'order.update_status':    { category: 'commerce', risk: 'medium', sr: 'Promena statusa narudžbine' },
  'refund.create':          { category: 'finance', risk: 'critical', hardApproval: true, ownerOnly: true, sr: 'Povraćaj novca' },
  'payment.configure':      { category: 'finance', risk: 'critical', ownerOnly: true, sr: 'Podešavanje plaćanja' },
  'customer.upsert':        { category: 'customers', risk: 'low', sr: 'Dodavanje/izmena kupca' },
  'customer.delete':        { category: 'customers', risk: 'high', hardApproval: true, ownerOnly: true, sr: 'Brisanje kupca' },
  'followup.create':        { category: 'customers', risk: 'low', nonConsequential: true, sr: 'Kreiranje follow-up zadatka' },
  'brain.fact.propose':     { category: 'knowledge', risk: 'low', nonConsequential: true, sr: 'Predlog poslovne činjenice (nepotvrđeno)' },
  'automation.propose':     { category: 'automation', risk: 'low', nonConsequential: true, sr: 'Predlog automatizacije (neaktivan)' },
  'automation.enable':      { category: 'automation', risk: 'high', ownerOnly: true, sr: 'Aktiviranje automatizacije' },
  'social.post.draft':      { category: 'social', risk: 'low', nonConsequential: true, sr: 'Nacrt objave' },
  'social.post.publish':    { category: 'social', risk: 'high', hardApproval: true, external: true, integrationParam: 'platform', sr: 'Objavljivanje na društvenoj mreži (simulacija)' },
  'campaign.plan':          { category: 'marketing', risk: 'low', nonConsequential: true, sr: 'Plan kampanje' },
  'campaign.launch':        { category: 'marketing', risk: 'high', hardApproval: true, external: true, sr: 'Pokretanje kampanje (simulacija)' },
  'ads.budget.change':      { category: 'marketing', risk: 'critical', hardApproval: true, ownerOnly: true, sr: 'Promena budžeta oglasa' },
  'inquiry.create':         { category: 'customers', risk: 'low', nonConsequential: true, sr: 'Kreiranje upita kupca' },
  'lesson.record':          { category: 'knowledge', risk: 'low', nonConsequential: true, sr: 'Beleženje kandidat-lekcije' },
};
export const isKnownAction = (t: string) => Object.prototype.hasOwnProperty.call(ACTIONS, t);
