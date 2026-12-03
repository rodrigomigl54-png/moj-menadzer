/** Connector manifests. "status" is the truthful integration state shown in the UI. */
export interface Capability { key: string; direction: 'read' | 'write'; sr: string; availableInMvp: boolean }
export interface ConnectorManifest {
  key: string; name: string; kind: 'channel' | 'commerce' | 'hosting' | 'payment' | 'local';
  status: 'local' | 'simulated' | 'documented_only';
  auth: string; requirements: string[]; pricing: string; capabilities: Capability[];
  webhooks: string; limitations: string[]; channels?: string[];
}

export const CONNECTORS: ConnectorManifest[] = [
  { key: 'website', name: 'Sajt (chat, forme, glas)', kind: 'local', status: 'local', auth: 'nije potrebna (ugrađeno)', requirements: [], pricing: 'besplatno (lokalno)',
    channels: ['web_chat', 'web_form', 'web_voice'],
    capabilities: [{ key: 'chat', direction: 'read', sr: 'Chat sa posetiocima', availableInMvp: true }, { key: 'forms', direction: 'read', sr: 'Kontakt forme', availableInMvp: true },
      { key: 'reply', direction: 'write', sr: 'Odgovor u chatu', availableInMvp: true }, { key: 'voice', direction: 'read', sr: 'Glasovni razgovor (WebRTC)', availableInMvp: true }],
    webhooks: 'nije primenljivo', limitations: ['Radi samo na lokalnom preview hostu dok sajt nije stvarno objavljen.'] },
  { key: 'whatsapp', name: 'WhatsApp Business (Cloud API)', kind: 'channel', status: 'simulated', auth: 'Meta System User token (OAuth/Business)',
    requirements: ['Meta Business nalog i verifikacija', 'Broj telefona registrovan na WhatsApp Business Platform', 'Odobreni šabloni poruka'],
    pricing: 'PLAĆENO po poruci koju inicira biznis (zavisi od kategorije i tržišta)',
    capabilities: [{ key: 'receive', direction: 'read', sr: 'Prijem poruka', availableInMvp: true }, { key: 'send_session', direction: 'write', sr: 'Odgovor u 24h prozoru', availableInMvp: true },
      { key: 'send_template', direction: 'write', sr: 'Šablonske poruke van prozora', availableInMvp: true }, { key: 'status', direction: 'read', sr: 'Status isporuke', availableInMvp: true }],
    webhooks: 'X-Hub-Signature-256 (HMAC SHA-256)', limitations: ['SIMULACIJA — nijedna stvarna poruka se ne šalje.', 'Van 24h prozora dozvoljeni su samo odobreni šabloni.'] },
  { key: 'instagram', name: 'Instagram (API with Instagram Login)', kind: 'channel', status: 'simulated', auth: 'OAuth (Instagram Login)',
    requirements: ['Profesionalni Instagram nalog', 'Meta App Review / Advanced Access za druge biznise'], pricing: 'API besplatan (provereno: nema naplate po poruci)',
    capabilities: [{ key: 'dm', direction: 'read', sr: 'Direktne poruke', availableInMvp: true }, { key: 'reply', direction: 'write', sr: 'Odgovor na DM', availableInMvp: true },
      { key: 'publish', direction: 'write', sr: 'Objavljivanje sadržaja', availableInMvp: true }],
    webhooks: 'Meta potpis (HMAC SHA-256)', limitations: ['SIMULACIJA.'] },
  { key: 'facebook', name: 'Facebook stranica / Messenger', kind: 'channel', status: 'simulated', auth: 'OAuth (Facebook Login)',
    requirements: ['Administrator stranice', 'Meta App Review'], pricing: 'nije provereno', capabilities: [
      { key: 'messages', direction: 'read', sr: 'Poruke stranice', availableInMvp: true }, { key: 'reply', direction: 'write', sr: 'Odgovor', availableInMvp: true },
      { key: 'publish', direction: 'write', sr: 'Objava na stranici', availableInMvp: true }],
    webhooks: 'Meta potpis', limitations: ['SIMULACIJA.', 'Cene i ograničenja nisu provereni.'] },
  { key: 'tiktok', name: 'TikTok', kind: 'channel', status: 'simulated', auth: 'OAuth (TikTok for Developers)',
    requirements: ['Odobrenje aplikacije i audit pre javne vidljivosti', 'Izričita saglasnost korisnika za svako otpremanje'],
    pricing: 'Content Posting API besplatan; Business Messaging — dostupnost za Srbiju NIJE potvrđena',
    capabilities: [{ key: 'publish', direction: 'write', sr: 'Objavljivanje (Content Posting API)', availableInMvp: true },
      { key: 'messages', direction: 'read', sr: 'Poruke (Business Messaging — region nije potvrđen)', availableInMvp: false }],
    webhooks: 'TikTok potpis', limitations: ['SIMULACIJA.', 'Poruke nisu dostupne dok se ne potvrdi region.'] },
  { key: 'email', name: 'Email (SMTP/IMAP)', kind: 'channel', status: 'simulated', auth: 'SMTP/IMAP kredencijali ili OAuth',
    requirements: ['Poslovni email nalog'], pricing: 'besplatno (ograničenja provajdera)',
    capabilities: [{ key: 'receive', direction: 'read', sr: 'Prijem emailova', availableInMvp: true }, { key: 'send', direction: 'write', sr: 'Slanje', availableInMvp: true }],
    webhooks: 'IMAP polling', limitations: ['SIMULACIJA u ovom okruženju (nema lokalnog SMTP servera).'] },
  { key: 'shopify', name: 'Shopify (Admin GraphQL API)', kind: 'commerce', status: 'simulated', auth: 'Custom app access token po prodavnici',
    requirements: ['Shopify prodavnica ili development store'], pricing: 'API besplatan; Shopify pretplata je plaćena',
    capabilities: [{ key: 'products_read', direction: 'read', sr: 'Uvoz proizvoda', availableInMvp: true }, { key: 'orders_read', direction: 'read', sr: 'Narudžbine', availableInMvp: false },
      { key: 'products_write', direction: 'write', sr: 'Izmena proizvoda', availableInMvp: false }],
    webhooks: 'X-Shopify-Hmac-Sha256', limitations: ['SIMULACIJA: uvoz iz sintetičkog kataloga.', 'REST je zastareo — prava integracija mora koristiti GraphQL.'] },
  { key: 'hostinger', name: 'Hostinger (domeni, DNS, VPS)', kind: 'hosting', status: 'documented_only', auth: 'API token', requirements: ['Hostinger nalog'],
    pricing: 'API besplatan; domeni i hosting su PLAĆENI', capabilities: [{ key: 'dns', direction: 'write', sr: 'DNS zapisi', availableInMvp: false }],
    webhooks: 'nema', limitations: ['Nije povezano. Objavljivanje je lokalna simulacija.'] },
  { key: 'godaddy', name: 'GoDaddy (domeni, DNS)', kind: 'hosting', status: 'documented_only', auth: 'API key/secret', requirements: ['GoDaddy nalog (uslov pristupa API-ju treba proveriti)'],
    pricing: 'API besplatan; domeni PLAĆENI', capabilities: [{ key: 'dns', direction: 'write', sr: 'DNS zapisi', availableInMvp: false }], webhooks: 'nema', limitations: ['Nije povezano.'] },
  { key: 'namecheap', name: 'Namecheap', kind: 'hosting', status: 'documented_only', auth: 'API key + IPv4 whitelist', requirements: ['≥20 domena ili ≥$50 na nalogu/potrošeno'],
    pricing: 'API besplatan uz uslove; domeni PLAĆENI', capabilities: [{ key: 'dns', direction: 'write', sr: 'DNS zapisi', availableInMvp: false }], webhooks: 'nema', limitations: ['Nije povezano.'] },
  { key: 'payment_sim', name: 'Simulator plaćanja', kind: 'payment', status: 'local', auth: 'HMAC tajna (lokalno)', requirements: [],
    pricing: 'besplatno — NE vrši stvarnu naplatu', capabilities: [{ key: 'checkout', direction: 'write', sr: 'Hosted checkout (simulacija)', availableInMvp: true },
      { key: 'refund', direction: 'write', sr: 'Povraćaj (simulacija, samo vlasnik)', availableInMvp: true }],
    webhooks: 'HMAC SHA-256 + timestamp', limitations: ['Kartični podaci se nikada ne unose niti čuvaju.', 'Pravi provajder za Srbiju nije izabran (odluka D-08).'] },
];
export const connectorByKey = (k: string) => CONNECTORS.find((c) => c.key === k);
/** Channels customers can write from (and that the inbox shows). */
export const CHANNELS = ['web_chat', 'web_form', 'web_voice', 'whatsapp', 'instagram', 'facebook', 'tiktok', 'email'] as const;
export type Channel = (typeof CHANNELS)[number];
