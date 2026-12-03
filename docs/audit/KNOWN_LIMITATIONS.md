# Poznata ograničenja

| Polje | Vrednost |
|---|---|
| Datum | 2026-12-03 |
| Važi za | MVP na grani `claude/nice-cray-fodtt3` i online pregled preko GitHub Codespaces |

## 1. AI i jezik

| Ograničenje | Posledica | Šta je potrebno |
|---|---|---|
| **Nema jezičkog modela (LLM).** Menadžer, agenti, chat i izmena sajta rečima rade po pravilima i šablonima | Razumeju samo poznate formulacije. Nepoznat zahtev se jasno prijavljuje i ništa ne menja | Odluka D-04: lokalni model (Ollama na serveru) ili plaćeni model sa limitom |
| Agenti ne „razmišljaju" | Predlozi su šablonski, zasnovani na potvrđenim činjenicama | Isto kao gore |
| Istraživački agent nema pristup internetu | Ne pronalazi javne podatke o biznisu | Odluka Q-14 |

## 2. Glas

- Nema srpskog STT-a, a TTS (espeak-ng) zvuči robotski.
- U online pregledu WebRTC zvuk verovatno ne prolazi.
- Detalji su u [`VOICE_STATUS.md`](VOICE_STATUS.md).

## 3. Integracije (sve simulirane)

| Oblast | Stanje |
|---|---|
| WhatsApp, Instagram, Facebook, TikTok, Email | Simulatori sa potpisanim webhook-ovima. Nijedna poruka ne izlazi napolje |
| Plaćanje karticom | Simulator. U demo okruženju **svako ko zna referencu plaćanja može da ga označi kao plaćeno** — namerno, nikad za produkciju |
| Shopify | Simuliran uvoz proizvoda |
| Domeni i DNS (Hostinger, GoDaddy, Namecheap) | Samo opisani u katalogu |
| Objava sajta | Samo lokalni host (u pregledu: privatni port Codespace-a). Nema javnog domena |
| Marketing kampanje | Bez troška; rezultati su sintetički i označeni |

## 4. Online pregled (GitHub Codespaces)

| Ograničenje | Detalj |
|---|---|
| Ne radi stalno | Codespace se pokreće na zahtev. Posle **30 minuta neaktivnosti** (podrazumevano, podesivo 5–240 min) se zaustavlja, a otvaranje linka ga ponovo pokreće |
| Prvo pokretanje traje | ~5 minuta (instalacija); kasnija pokretanja ~1 minut |
| Besplatna kvota | GitHub Free: **120 core-sati mesečno** (2-core mašina ≈ 60 sati rada) i **15 GB skladišta**. Bez dodatog načina plaćanja korišćenje se **blokira** kada se kvota potroši, ne naplaćuje se |
| Privatnost | Portovi su privatni: link radi samo kada ste prijavljeni na GitHub kao vlasnik Codespace-a. Pristupni kolačić ističe posle ~3 h, pa se prijava ponavlja |
| Nije provereno iznutra | Ovo okruženje ne može da pokrene Codespace. Konfiguracija je proverena na isti način kao u Codespace-u: čist checkout, ne-root korisnik u CI-ju, simulirane Codespaces adrese. Prvo stvarno pokretanje je ipak prvi test u Codespace-u |
| Podaci | Svaki novi Codespace ima svoju bazu sa svežim sintetičkim podacima. Brisanjem Codespace-a brišu se i podaci |
| Ažuriranje | Pri svakom pokretanju se povlače nove izmene sa iste grane (samo fast-forward). Codespace koji je već pokrenut treba zaustaviti i ponovo pokrenuti |

## 5. Bezbednost i rad sa stvarnim podacima

Vidi [`SECURITY_AUDIT.md`](SECURITY_AUDIT.md) §8. Ukratko:
- ograničenje zahteva u memoriji;
- nema verifikacije email-a, resetovanja lozinke ni 2FA;
- nema brisanja podataka kupca na zahtev ni rokova čuvanja;
- nema rezervnih kopija;
- nije rađen nezavisni penetracioni test.

**Ovaj MVP nije za stvarne podatke.**

## 6. Tehnička ograničenja

- Jedan proces, jedna baza. Nema horizontalnog skaliranja ni reda poslova van baze.
- Prikaz je testiran u Chromium-u. Firefox i Safari nisu automatski testirani.
- Sajtovi i aplikacija su na srpskom (latinica). U Podešavanjima postoji izbor „Pismo: latinica/ćirilica" i čuva se, ali **trenutno nema efekta** (nema preslovljavanja). Ćirilica se razume u ulaznim porukama, npr. odjava „СТОП".
- `@fastify/static` je naveden kao zavisnost, a ne koristi se (bezopasno; za čišćenje).
- E2E test menja demo podatke (narudžbine, cena). U Codespace-u to nije problem jer svaki novi Codespace dobija sveže podatke.

## 7. Šta NIJE implementirano

- Prave integracije sa bilo kojom spoljnom platformom.
- Pravi platni provajder i povraćaj novca.
- Telefonija (PSTN).
- Kalendar i zakazivanje termina kao posebna funkcija (Q-11).
- Javni hosting, domen, HTTPS sertifikat za produkciju.
- Više korisnika po biznisu (uloge zaposlenih).
- Fiskalizacija i PDV obračun (Q-19).
