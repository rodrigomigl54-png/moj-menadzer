import type { Autonomy } from '../policy/engine.js';

export interface AgentDefinition {
  key: string; name: string; purpose: string;
  actions: string[]; defaultAutonomy: Autonomy; maxAutonomy: Autonomy;
  dataAccess: string[]; riskNotes: string[];
}

export const AGENTS: AgentDefinition[] = [
  { key: 'manager', name: 'Centralni AI menadžer', purpose: 'Razume zahteve vlasnika, raspoređuje posao agentima, proverava rezultate i izveštava.',
    actions: ['task.create'], defaultAutonomy: 'autonomous', maxAutonomy: 'autonomous', dataAccess: ['sažetak svih modula'],
    riskNotes: ['Ne izvršava radnje sam — delegira ih agentima i svaka prolazi proveru dozvola.'] },
  { key: 'website_builder', name: 'Website Builder agent', purpose: 'Pravi predloge dizajna, nacrte sajtova i izmene kroz razgovor.',
    actions: ['site.draft.create', 'site.patch', 'site.rollback', 'site.publish', 'task.create'], defaultAutonomy: 'recommend', maxAutonomy: 'autonomous',
    dataAccess: ['Business Brain (potvrđene činjenice)', 'medijska biblioteka', 'katalog proizvoda'],
    riskNotes: ['Objavljivanje uvek traži vaše odobrenje.', 'Sajt prikazuje samo potvrđene činjenice; netačni podaci mogu zavarati kupce.'] },
  { key: 'ecommerce', name: 'E-commerce agent', purpose: 'Upravlja katalogom, zalihama i statusima narudžbina.',
    actions: ['product.upsert', 'product.price_change', 'inventory.adjust', 'order.update_status', 'task.create'], defaultAutonomy: 'recommend', maxAutonomy: 'autonomous',
    dataAccess: ['katalog', 'zalihe', 'narudžbine'], riskNotes: ['Promene cena uvek traže odobrenje.', 'Povraćaj novca agent nikada ne može da izvrši.'] },
  { key: 'communication', name: 'Agent za komunikaciju sa kupcima', purpose: 'Predlaže i (uz dozvolu i saglasnost) šalje odgovore kupcima.',
    actions: ['message.send', 'message.campaign_send', 'followup.create', 'task.create'], defaultAutonomy: 'recommend', maxAutonomy: 'autonomous',
    dataAccess: ['kontakt podaci kupaca (minimalno)', 'razgovori'],
    riskNotes: ['Pogrešno poslata poruka ne može se povući.', 'Promotivne poruke zahtevaju izričitu saglasnost kupca.', 'Grupno slanje uvek traži odobrenje.'] },
  { key: 'customers', name: 'Agent za upravljanje kupcima', purpose: 'Vodi evidenciju kupaca, statuse i follow-up zadatke.',
    actions: ['customer.upsert', 'followup.create', 'task.create'], defaultAutonomy: 'recommend', maxAutonomy: 'autonomous',
    dataAccess: ['kupci', 'narudžbine', 'razgovori'], riskNotes: ['Prikuplja samo podatke potrebne za posao.', 'Brisanje kupaca može samo vlasnik.'] },
  { key: 'analysis', name: 'Agent za poslovnu analizu', purpose: 'Analizira podatke i daje preporuke sa obrazloženjem.',
    actions: ['task.create', 'lesson.record'], defaultAutonomy: 'observe', maxAutonomy: 'recommend', dataAccess: ['zbirni podaci'],
    riskNotes: ['Zaključci iz malog broja podataka mogu biti pogrešni — prikazujemo pouzdanost.'] },
  { key: 'voice', name: 'Glasovni agent', purpose: 'Razgovara glasom sa vlasnikom i posetiocima sajta.',
    actions: ['inquiry.create', 'task.create'], defaultAutonomy: 'autonomous', maxAutonomy: 'autonomous',
    dataAccess: ['potvrđene činjenice', 'minimalni podaci za upit'], riskNotes: ['Govori samo potvrđene informacije.', 'Prepoznavanje govora trenutno nije aktivno (nema lokalnog STT modela).'] },
  { key: 'automation', name: 'Agent za automatizacije', purpose: 'Prepoznaje ponavljajuće radnje i predlaže automatizacije.',
    actions: ['automation.propose', 'task.create'], defaultAutonomy: 'recommend', maxAutonomy: 'recommend', dataAccess: ['istorija događaja'],
    riskNotes: ['Predložene automatizacije su uvek neaktivne dok ih vi ne uključite.'] },
  { key: 'research', name: 'Istraživački agent', purpose: 'Analizira dokumente i sadržaj koji vlasnik dostavi.',
    actions: ['brain.fact.propose', 'task.create'], defaultAutonomy: 'recommend', maxAutonomy: 'recommend', dataAccess: ['dokumenti vlasnika'],
    riskNotes: ['Spoljni sadržaj je nepouzdan — sve što pronađe ostaje nepotvrđeno dok ne potvrdite.', 'U MVP-u ne pristupa internetu.'] },
  { key: 'social', name: 'Agent za društvene mreže', purpose: 'Priprema nacrte objava.',
    actions: ['social.post.draft', 'social.post.publish', 'task.create'], defaultAutonomy: 'recommend', maxAutonomy: 'recommend', dataAccess: ['brend', 'medijska biblioteka'],
    riskNotes: ['Objave utiču na ugled — objavljivanje uvek traži odobrenje.', 'Integracije su simulirane.'] },
  { key: 'marketing', name: 'Agent za marketing i oglase', purpose: 'Analizira, planira i upoređuje kampanje.',
    actions: ['campaign.plan', 'campaign.launch', 'task.create', 'lesson.record'], defaultAutonomy: 'observe', maxAutonomy: 'recommend', dataAccess: ['rezultati kampanja (simulirani)'],
    riskNotes: ['Nikada ne troši novac.', 'Preporuke uzimaju u obzir veličinu uzorka i neizvesnost.'] },
];
export const agentByKey = (k: string) => AGENTS.find((a) => a.key === k);
