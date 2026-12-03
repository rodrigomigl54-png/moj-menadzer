/** Synthetic demo data — invented businesses, people and contacts. No real persons or companies. */
export const DEMO_PASSWORD = 'Demo-lozinka-2026!';
export const OWNERS = [
  { email: 'demo@mojmenadzer.local', displayName: 'Demo Vlasnik', password: DEMO_PASSWORD },
  { email: 'drugi@mojmenadzer.local', displayName: 'Drugi Vlasnik (test izolacije)', password: DEMO_PASSWORD },
];

export const BUSINESSES = [
  { owner: 0, name: 'Salon Lavanda', industry: 'beauty', modes: ['service'], siteType: 'service' as const,
    onboarding: { tagline: 'Nega kose i lica u srcu Novog Sada', description: 'Mali salon sa četiri radna mesta. Šišanje, farbanje, feniranje i tretmani lica, uz zakazivanje termina.',
      services: [{ name: 'Žensko šišanje', price: '1.800', duration_min: 45 }, { name: 'Muško šišanje', price: '1.000', duration_min: 30 }, { name: 'Farbanje kose', price: '4.500', duration_min: 120 },
        { name: 'Feniranje', price: '900', duration_min: 30 }, { name: 'Tretman lica', price: '3.200', duration_min: 60 }],
      hours: { mon: { open: '09:00', close: '20:00' }, tue: { open: '09:00', close: '20:00' }, wed: { open: '09:00', close: '20:00' }, thu: { open: '09:00', close: '20:00' }, fri: { open: '09:00', close: '20:00' }, sat: { open: '09:00', close: '15:00' }, sun: { closed: true as const } },
      address: 'Primer ulica 12', city: 'Novi Sad', phone: '+381 21 000 0012', email: 'kontakt@salon-lavanda.example', primaryColor: '#6d4c8f', tone: 'topao i profesionalan',
      faq: [{ q: 'Da li moram da zakažem termin?', a: 'Preporučujemo zakazivanje, ali primamo i bez zakazivanja kada ima slobodnih mesta.' }, { q: 'Da li mogu da platim karticom?', a: 'Da, u salonu primamo kartice i gotovinu.' }],
      policies: { 'Otkazivanje termina': 'Termin možete otkazati najkasnije 4 sata ranije.' } } },
  { owner: 0, name: 'Bašta i Dom', industry: 'retail_general', modes: ['physical_retail'], siteType: 'physical_store' as const,
    onboarding: { tagline: 'Ručno rađene sveće, keramika i dekor za dom', description: 'Mala porodična radnja i online prodavnica predmeta za dom.',
      hours: { mon: { open: '10:00', close: '19:00' }, tue: { open: '10:00', close: '19:00' }, wed: { open: '10:00', close: '19:00' }, thu: { open: '10:00', close: '19:00' }, fri: { open: '10:00', close: '19:00' }, sat: { open: '10:00', close: '14:00' }, sun: { closed: true as const } },
      address: 'Ogledna 5', city: 'Kragujevac', phone: '+381 34 000 0005', email: 'prodaja@basta-dom.example', primaryColor: '#5f7a3a',
      faq: [{ q: 'Koliko traje dostava?', a: 'Dostava kurirskom službom traje 1 do 3 radna dana.' }],
      policies: { 'Povraćaj robe': 'Neoštećenu robu možete vratiti u roku od 14 dana od prijema.', 'Dostava': 'Dostava je besplatna za narudžbine preko 8.000 RSD.' } },
    products: [
      { kind: 'physical', name: 'Sveća lavanda', priceMinor: 120000, initialStock: 25, weightGrams: 300, description: 'Sojina sveća sa mirisom lavande, 200 g.' },
      { kind: 'physical', name: 'Keramička šolja', priceMinor: 180000, initialStock: 8, weightGrams: 400, description: 'Ručno oslikana šolja, 300 ml.' },
      { kind: 'physical', name: 'Laneni stolnjak', priceMinor: 490000, initialStock: 2, weightGrams: 700, description: 'Stolnjak od lana, 140×180 cm.' },
      { kind: 'physical', name: 'Vaza od gline', priceMinor: 350000, initialStock: 0, weightGrams: 900, description: 'Ručno rađena vaza.' },
    ] },
  { owner: 0, name: 'Učionica Plus', industry: 'digital_education', modes: ['digital_products'], siteType: 'digital_store' as const,
    onboarding: { tagline: 'Praktični digitalni vodiči za male biznise', description: 'Elektronski priručnici i šabloni za vođenje malog biznisa.', email: 'podrska@ucionica-plus.example',
      faq: [{ q: 'Kako dobijam proizvod?', a: 'Odmah nakon potvrđenog plaćanja dobijate link za preuzimanje koji važi 72 sata.' }],
      policies: { 'Digitalni sadržaj': 'Digitalni proizvodi se isporučuju odmah; povraćaj nije moguć nakon preuzimanja, osim ako je fajl neispravan.' } },
    products: [
      { kind: 'digital', name: 'Vodič: Prvih 100 kupaca', priceMinor: 99000, description: 'PDF vodič (sintetički primer).', digitalContent: 'SINTETIČKI DEMO SADRŽAJ — Vodič: Prvih 100 kupaca.\n1. Definišite ponudu.\n2. Pitajte postojeće kupce za preporuke.' },
      { kind: 'digital', name: 'Šablon: Mesečni budžet', priceMinor: 59000, description: 'Tabela za planiranje budžeta (sintetički primer).', digitalContent: 'SINTETIČKI DEMO SADRŽAJ — Šablon budžeta: prihodi, troškovi, rezerva.' },
    ] },
  { owner: 1, name: 'Restoran Kod Mosta', industry: 'restaurant', modes: ['hospitality'], siteType: 'service' as const,
    onboarding: { tagline: 'Domaća kuhinja pored reke', description: 'Restoran domaće kuhinje sa baštom.', address: 'Rečna 1', city: 'Šabac', phone: '+381 15 000 0001',
      services: [{ name: 'Dnevni meni', price: '950' }, { name: 'Riblja čorba', price: '650' }],
      hours: { mon: { open: '11:00', close: '23:00' }, tue: { open: '11:00', close: '23:00' }, wed: { open: '11:00', close: '23:00' }, thu: { open: '11:00', close: '23:00' }, fri: { open: '11:00', close: '24:00' }, sat: { open: '11:00', close: '24:00' }, sun: { open: '12:00', close: '22:00' } } } },
];

export const INDUSTRY_KNOWLEDGE = [
  ['general', 'Saglasnost za promotivne poruke', 'Promotivne poruke šaljite samo uz izričitu, dokazivu saglasnost kupca i omogućite jednostavnu odjavu. Proverite usklađenost sa ZZPL uz pravnika.', 'Moj Menadžer opšte smernice'],
  ['general', 'Odgovor na upite', 'Brz odgovor na upit povećava verovatnoću kupovine; za upite van radnog vremena postavite jasno očekivanje kada stiže odgovor.', 'Moj Menadžer opšte smernice'],
  ['beauty', 'Podsetnici za termine', 'Podsetnik dan pre termina je transakciona poruka i obično smanjuje broj propuštenih termina.', 'Moj Menadžer opšte smernice'],
  ['restaurant', 'Radno vreme i meni', 'Kupci najčešće pitaju za radno vreme, rezervacije i meni — držite ih ažurnim na sajtu.', 'Moj Menadžer opšte smernice'],
  ['retail_general', 'Zalihe', 'Prikazujte samo proizvode koji su na stanju ili jasno označite „nema na stanju”.', 'Moj Menadžer opšte smernice'],
  ['digital_education', 'Isporuka digitalnih proizvoda', 'Link za preuzimanje sa ograničenim trajanjem i brojem preuzimanja smanjuje deljenje.', 'Moj Menadžer opšte smernice'],
] as const;
