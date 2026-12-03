# Matrica provere funkcionalnosti

| Polje | Vrednost |
|---|---|
| Datum | 2026-12-03 |
| Grana | `claude/nice-cray-fodtt3` |
| Izvor dokaza | Automatski testovi u repozitorijumu (`apps/server/test`, `services/voice/tests`, `services/voice/selftest.py`, `tests/e2e/run.mjs`), CI na GitHub Actions (`.github/workflows/ci.yml`) i ručni pregled koda |

## Legenda

| Oznaka | Značenje |
|---|---|
| ✅ **Radi i testirano** | Funkcija stvarno radi u ovom MVP-u i ima automatski test koji je izvršen i prošao |
| 🟡 **Delimično** | Radi, ali sa bitnim ograničenjem (opisano u koloni „Napomena") |
| 🔵 **Simulirano** | Tok je kompletan i testiran, ali spoljni sistem (kanal, plaćanje, objava) je **simulator** — ništa ne izlazi napolje |
| ⛔ **Nije implementirano** | Ne postoji u kodu |
| 🔌 **Zahteva buduću integraciju** | Postoji adapter/mesto za povezivanje, ali je potreban pravi servis, nalog ili odobrenje vlasnika |

„AI" u ovom MVP-u **nije jezički model**. Menadžer i agenti rade u determinističkom režimu: pravila, šabloni i potvrđene činjenice iz Business Brain-a. To je u aplikaciji jasno označeno.

## 1. Kontrolna tabla i 15 sekcija

| Sekcija (ruta) | Status | Dokaz | Napomena |
|---|---|---|---|
| Kontrolna tabla (`/`) | ✅ | E2E „kontrolna tabla prikazuje stvarne podatke" | Metrike iz baze (narudžbine, prihod, odobrenja, inbox) |
| AI menadžer (`menadzer`) | 🟡 | E2E „AI menadžer odgovara…", `modules.test.ts` | Radi deterministički (prepoznavanje namere + šabloni). **Nije LLM** |
| Odobrenja i zadaci (`odobrenja`) | ✅ | E2E „odobrenja: … cena promenjena", `gateway.test.ts` | Odobrenje izvršava radnju; odbijanje je ne izvršava |
| Inbox (`inbox`) | 🔵 | `comms.test.ts` | Objedinjeni inbox radi; poruke dolaze sa simuliranih kanala |
| Kupci (`kupci`) | ✅ | `comms.test.ts`, `tenancy.test.ts` | Segmentacija, saglasnosti, istorija |
| Marketing i mreže (`marketing`) | 🔵 | `modules.test.ts` | Plan i nacrti rade; „pokretanje" je simulacija; kampanje sa budžetom se nikad ne pokreću |
| Sajt / Website Builder (`sajt`) | ✅ / 🔵 | E2E (izmena, predlozi, glas na sajtu), `commerce_sites.test.ts` | Objava je samo na lokalni host (simulacija objave) |
| Prodavnica (`prodavnica`) | ✅ / 🔵 | E2E korpa → plaćanje, `commerce_sites.test.ts` | Plaćanje karticom je simulator |
| Business Brain (`brain`) | ✅ | `modules.test.ts`, `units.test.ts` | 5 kategorija; agent samo predlaže, vlasnik potvrđuje |
| Automatizacije (`automatizacije`) | ✅ | `modules.test.ts` | Okidači na događaje i dnevni raspored; spoljne radnje idu kroz gateway |
| Učenje (`ucenje`) | ✅ | `units.test.ts` (statistika), `modules.test.ts` | Simulirani rezultati su označeni kao simulirani |
| Agenti (`agenti`) | ✅ | `gateway.test.ts` | Uključivanje/isključivanje, nivo autonomije, maksimum po agentu |
| Integracije (`integracije`) | 🔵 | `comms.test.ts` | Svi kanali su simulatori sa potpisanim webhook-ovima |
| AI modeli i glas (`modeli`) | 🟡 | E2E „glas u aplikaciji", `modules.test.ts` | Nedostupni modeli prikazani kao „nije aktivan". Nema LLM-a ni STT-a |
| Bezbednost i podešavanja (`podesavanja`) | ✅ | E2E „hitno zaustavljanje", `auth.test.ts` | Sesije, audit, pravila dozvola, hitno zaustavljanje |
| Svetla/tamna tema | ✅ | E2E „tamna tema" | |
| Responsive (desktop / tablet / telefon) | ✅ | E2E „responsive: telefon (390px)" | Bez horizontalnog skrola na telefonu; tablet (820 px) proveren snimcima ekrana aplikacije i sajta |

## 2. Website Builder

| Funkcija | Status | Dokaz | Napomena |
|---|---|---|---|
| 3 vrste sajta (uslužni, fizička prodavnica, digitalna prodavnica) | ✅ | `commerce_sites.test.ts`, E2E | |
| Više predloga dizajna (3+), jedan preporučen | ✅ | E2E „3 predloga dizajna" | Predlozi se generišu iz potvrđenih podataka |
| Sajt kao JSON dokument (šema) | ✅ | `units.test.ts` | |
| Izmena prirodnim jezikom (srpski) | 🟡 | E2E „izmena rečima…", `commerce_sites.test.ts` | Pravila za poznate komande (boja, tema, sekcije, raspored, glas…). Nepoznata komanda se prijavljuje i ništa ne menja. **Nije LLM** |
| Verzije (nepromenljive) i vraćanje | ✅ | `commerce_sites.test.ts` | Vraćanje pravi novu verziju; baza odbija izmenu stare verzije |
| Provera kvaliteta (kontrast WCAG, SEO, alt tekst) | ✅ | `units.test.ts` | Greške blokiraju objavu |
| Pregled desktop / tablet / telefon | ✅ | Ručno + E2E snimci | |
| Objava | 🔵 | E2E „lokalna objava" | Samo lokalni host (:4100). Nema javnog domena |
| Tajni link pregleda nacrta | ✅ | `commerce_sites.test.ts` | |
| Chat na sajtu | 🟡 | E2E „chat na sajtu…" | Odgovara iz potvrđenih činjenica (deterministički) |
| Glasovni asistent na sajtu | 🟡 | E2E „glas na sajtu (WebRTC…)" | Vidi `VOICE_STATUS.md` |
| Domen / DNS (Hostinger, GoDaddy, Namecheap) | 🔌 | — | Samo opis u katalogu konektora |

## 3. E-commerce

| Funkcija | Status | Dokaz | Napomena |
|---|---|---|---|
| Proizvodi (fizički i digitalni), kategorije, zalihe | ✅ | `commerce_sites.test.ts` | |
| Korpa, obračun, dostava (zone, preuzimanje) | ✅ | E2E korpa, `commerce_sites.test.ts` | |
| Narudžbine i statusi | ✅ | E2E „narudžbina se vidi vlasniku" | |
| Plaćanje pouzećem | ✅ | `commerce_sites.test.ts` | |
| Plaćanje karticom | 🔵 | E2E „SIMULATOR plaćanja", `commerce_sites.test.ts` | Simulator sa HMAC potpisanim webhook-om. **Polje za karticu/CVV ne postoji nigde** |
| Digitalna isporuka (linkovi sa rokom i brojem preuzimanja) | ✅ | `commerce_sites.test.ts` | |
| Povraćaj novca | 🟡 | `gateway.test.ts` | Agent ga **ne može** pokrenuti; nema stvarnog povraćaja (nema pravog provajdera) |
| Pravi platni provajder (Srbija) | 🔌 | — | Odluka D-08 |
| Shopify | 🔵 | `connectors.ts` | Simulirani uvoz proizvoda |

## 4. Komunikacija, kupci, marketing, učenje

| Funkcija | Status | Dokaz | Napomena |
|---|---|---|---|
| Unified Inbox (svi kanali u jednom) | ✅ / 🔵 | `comms.test.ts` | Kanali su simulatori |
| WhatsApp, Instagram, Facebook, TikTok, Email | 🔵 | `comms.test.ts` | Simulirani, potpisani webhook-ovi kao kod pravih platformi |
| Web chat, web forme, web glas | ✅ | E2E | Rade na lokalnom hostu sajtova |
| Saglasnost i odjava („STOP", i ćirilicom) | ✅ | `comms.test.ts` | Svaka odlazna poruka prolazi proveru saglasnosti |
| Customer Manager i segmentacija | ✅ | `comms.test.ts` | |
| Marketing (plan, A/B varijante) | 🔵 | `modules.test.ts`, `units.test.ts` | Bez troška; rezultati su sintetički i označeni |
| Business Learning (lekcije, statistički test) | ✅ | `units.test.ts` | Mali uzorak → samo „opservacija" |

## 5. Centralni AI menadžer i 10 agenata

| Agent | Status | Podrazumevana / maksimalna autonomija | Napomena |
|---|---|---|---|
| Centralni menadžer | 🟡 | autonomno / autonomno (samo `task.create`) | Deterministički; delegira agentima |
| Website Builder | 🟡 | preporuka / autonomno | Pravila + šabloni |
| E-commerce | 🟡 | preporuka / … | Promena cene **uvek** traži odobrenje; povraćaj zabranjen |
| Komunikacija | 🟡 | preporuka / autonomno | Poštuje saglasnost i limite |
| Kupci | 🟡 | preporuka / autonomno | |
| Analiza | 🟡 | posmatranje / preporuka | |
| Glas | 🟡 | autonomno / autonomno (`inquiry.create`) | |
| Automatizacija | 🟡 | preporuka / preporuka | |
| Istraživanje | 🟡 | preporuka / preporuka | Samo predlaže činjenice; nema pristupa internetu |
| Društvene mreže | 🟡 | preporuka / preporuka | Objava je simulacija i traži odobrenje |
| Marketing | 🟡 | posmatranje / preporuka | Budžet > 0 se nikad ne pokreće |

Svi agenti su 🟡 jer rade bez jezičkog modela. Ograničenja dozvola su ✅ testirana (`gateway.test.ts`, `policy.test.ts`).

## 6. Permission Engine, audit, bezbednost

| Funkcija | Status | Dokaz |
|---|---|---|
| 3 nivoa autonomije (posmatranje, preporuka, autonomno) | ✅ | `policy.test.ts`, `gateway.test.ts` |
| Limiti (podrazumevana potrošnja = 0 din) | ✅ | `policy.test.ts` |
| Pravila vlasnika (dozvoli/zabrani po agentu i radnji) | ✅ | `gateway.test.ts` |
| Hitno zaustavljanje + ponovna lozinka za nastavak | ✅ | `gateway.test.ts`, E2E |
| Audit lanac (hash, samo dodavanje) | ✅ | `gateway.test.ts` |
| Izolacija biznisa (RLS) | ✅ | `tenancy.test.ts`, E2E „izolacija" |

## 7. Glas

Vidi [`VOICE_STATUS.md`](VOICE_STATUS.md). Ukratko:
- WebRTC, VAD, prekidanje, tišina i kontrola mikrofona: ✅ testirano lokalno i u CI-ju.
- Srpski TTS: 🟡 espeak-ng, robotski.
- Srpski STT: ⛔ nije aktivan (🔌 potreban model).
- Telefonija (PSTN): ⛔ van obima.
- U online pregledu (Codespaces): 🟡 interfejs vidljiv, ali zvučna veza verovatno ne radi.
