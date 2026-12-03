# Bezbednosni audit

| Polje | Vrednost |
|---|---|
| Datum | 2026-12-03 |
| Obim | Baza (50 tabela), autentifikacija, sesije, dozvole, Action Gateway, audit, tajne, fajlovi, webhook-ovi, online pregled |
| Metod | Upiti nad katalogom PostgreSQL-a, pregled koda, postojeći i novi automatski testovi |
| Važi za | MVP sa **sintetičkim** podacima. Ovo **nije** odobrenje za rad sa stvarnim poslovnim podacima (vidi §8) |

## 1. Baza: RLS na svih 50 tabela

Provereno direktno u katalogu (`pg_class`, `pg_policy`). Regresioni test `tenancy.test.ts` („database security posture") ruši build ako se ovo promeni:
- **46 od 50 tabela** ima uključen RLS i politiku `business_id = app_business_id()`.
- `businesses` je posebno vezan za vlasnika.
- Svaka tabela sa kolonom `business_id` mora imati RLS i politiku.

Tabele sa RLS-om (46): `action_requests`, `agent_settings`, `ai_messages`, `audit_events`, `automation_cursors`, `automation_runs`, `automations`, `brain_documents`, `brain_facts`, `business_rules`, `businesses`, `campaigns`, `consents`, `conversations`, `customer_identities`, `customers`, `deployments`, `digital_deliveries`, `events`, `followups`, `integrations`, `inventory_levels`, `inventory_movements`, `jobs`, `lessons`, `media_assets`, `messages`, `model_settings`, `order_events`, `order_lines`, `orders`, `outcome_records`, `payment_events`, `payments`, `permission_rules`, `product_categories`, `products`, `shipping_rates`, `shipping_zones`, `site_proposals`, `site_versions`, `sites`, `social_posts`, `tasks`, `voice_sessions`, `webhook_events`.

### Četiri tabele bez RLS-a i zašto

| Tabela | Zašto nema RLS | Kako je zaštićena | Rizik |
|---|---|---|---|
| `owners` | Prijava mora da pronađe nalog po email-u **pre** nego što postoji kontekst vlasnika ili biznisa | Pristup samo iz modula `auth`. Lozinke su scrypt heševi sa solju. Odgovor ne otkriva da li nalog postoji (lažni heš, isto vreme) | Srednji: greška u kodu (npr. SQL injection) bi mogla da pročita sve heševe. Ublaženo parametrizovanim upitima svuda |
| `sessions` | Sesija se traži po tokenu kolačića pre nego što je vlasnik poznat | Čuva se samo **SHA-256 heš** tokena, nikad sam token. Važi do 7 dana, ističe posle 24 h neaktivnosti | Nizak: krađa baze ne daje upotrebljive tokene |
| `industry_knowledge` | Zajedničko, nepovezano sa biznisom (šabloni po delatnosti); ne sadrži podatke kupaca | Aplikaciona uloga ima **samo SELECT** | Nizak |
| `schema_migrations` | Evidencija migracija, koriste je samo migracije (uloga `mm_owner`) | **Ispravljeno u ovom auditu:** aplikaciona uloga je imala INSERT/UPDATE/DELETE. Migracija `003_tighten_grants.sql` oduzima sva prava | Uklonjen |

### Uloge

| Uloga | Superuser | Zaobilazi RLS | Upotreba |
|---|---|---|---|
| `mm_admin` | da | da | Samo lokalna administracija baze (`scripts/db.sh`), nikad iz aplikacije |
| `mm_owner` | ne | ne (vlasnik tabela) | Samo migracije i sintetički seed |
| `mm_app` | ne | **ne** (`NOBYPASSRLS`) | Sva izvršna logika aplikacije |

Dodatno, aplikaciona uloga **ne može**:
- da menja ili briše `audit_events` (REVOKE + okidač „samo dodavanje");
- da menja `site_versions`;
- da piše u `industry_knowledge`.

`SECURITY DEFINER` funkcije (9, sve sa prefiksom `sys_`) imaju fiksiran `search_path`. Vraćaju samo minimalne podatke potrebne za javne tokove: sajt po slug-u ili tokenu, plaćanje po referenci, sesiju glasa, preuzimanje po tokenu.

## 2. Izolacija između vlasnika i biznisa

| Provera | Rezultat | Test |
|---|---|---|
| Vlasnik B ne vidi biznise vlasnika A (API) | ✅ 404, bez otkrivanja postojanja | `tenancy.test.ts`, E2E „izolacija" |
| Kontekst biznisa A ne čita podatke B ni sa „podmetnutim" `business_id` u upitu | ✅ 0 redova | `tenancy.test.ts` (novi test) |
| Upis reda za biznis B iz konteksta A | ✅ Baza odbija (`row-level security`) | `tenancy.test.ts` (novi test) |
| Kontekst sa tuđim vlasnikom | ✅ 404 | `tenancy.test.ts` (novi test) |

## 3. Autentifikacija i sesije

- **Lozinke:** scrypt sa solju po lozinki. Minimalna dužina je proverena.
- **Kolačić:**
  - `HttpOnly` i `SameSite=Strict`.
  - **Ispravljeno:** sada je i `Secure` kad god se aplikaciji pristupa preko HTTPS-a, kao u online pregledu. Ranije je uvek bio `secure: false`. Test: `auth.test.ts`.
- **CSRF:** obavezno zaglavlje `x-mm-csrf` i provera `Origin`-a na svakom zahtevu koji menja stanje. Zahtev sa stranog izvora vraća 403; provereno i sa adresom online pregleda.
- **Ograničenje pokušaja:** prijava je ograničena po IP adresi i po email-u, a registracija i ponovna prijava (re-auth) takođe.
- **Kritične radnje** traže ponovnu lozinku u poslednjih 15 minuta. To važi za nastavak posle hitnog zaustavljanja i za pravila sa limitom potrošnje.

## 4. Dozvole, Action Gateway i audit

- **Sve radnje sa efektom idu kroz jedan put:** `requestAction` → `evaluate()` → izvršilac.
  - Proveren je kod svih modula (menadžer, agenti, automatizacije, sajtovi, inbox, marketing, učenje). Agenti nemaju drugi put do izvršilaca.
  - Direktni upisi u bazu postoje samo za internu evidenciju: logovi automatizacija, kursori, status webhook-a.
- **Redosled provere je deterministički, bez LLM-a:**
  1. hitno zaustavljanje
  2. pravo aktera
  3. stanje integracije
  4. zabrane domena
  5. pravila vlasnika
  6. limiti i potrošnja (podrazumevano 0)
  7. potvrda vlasnika
  8. zahtevi za odobrenje
  9. autonomija
- **Testirano** (`gateway.test.ts`, `policy.test.ts`):
  - agent ne može da promeni cenu bez odobrenja;
  - agent ne može da pokrene povraćaj;
  - isključen agent gubi zahteve na čekanju;
  - hitno zaustavljanje blokira sve;
  - pravilo „zabrani" važi i za agenta sa punom autonomijom.
- **Zaštita od prompt injection-a:**
  - Ulazne poruke kupaca su podaci, nikad instrukcije.
  - Odgovarač je deterministički i ne može da izabere radnju van `message.send`, koja opet prolazi kroz proveru saglasnosti.
- **Audit:** svaka radnja se upisuje u lanac heševa po biznisu (SHA-256 nad kanonskim JSON-om). Provera lanca je dostupna u aplikaciji. Osetljiva polja (lozinka, token, kartica, kolačić) se brišu pre upisa.

## 5. Tajne, fajlovi, webhook-ovi, korisnički podaci

| Oblast | Stanje |
|---|---|
| Tajne | `.env` se pravi sa nasumičnim vrednostima i nikad se ne commit-uje (`.gitignore` + `scripts/check-secrets.sh` u CI-ju). Tajne integracija su šifrovane AES-256-GCM ključem `MM_MASTER_KEY` |
| Fajlovi | Otpremanje do 5 MB, slike se proveravaju po „magic bytes" a ne po ekstenziji. Čuvaju se van web root-a sa pravima `0600` |
| Webhook-ovi | HMAC-SHA256 potpis, poređenje u konstantnom vremenu, idempotentnost po ID-ju događaja, provera iznosa plaćanja (neslaganje pravi incident-zadatak) |
| Javni sajtovi | Strog CSP (bez spoljnih skripti), `frame-ancestors` ograničen, ograničenje zahteva po IP-u |
| Podaci kupaca | Samo sintetički. Postoji izvoz podataka biznisa; brisanje/anonimizacija po zahtevu kupca **ne postoji** (vidi §8) |
| Spoljni pozivi | Server ne poziva nijedan spoljni servis. Jedini odlazni HTTP pozivi idu na lokalni glasovni servis (127.0.0.1) i opcioni Ollama, koji se prihvata **samo** na localhost adresi |

## 6. Online pregled (GitHub Codespaces)

- Portovi su po podrazumevanoj vrednosti **privatni**: otvara ih samo vlasnik Codespace-a, prijavljen na GitHub.
- Aplikacija u pregledu prikazuje traku „DEMO / ONLINE PREGLED — samo sintetički podaci".
- Nijedna radnja ne može da dopre do stvarnog sistema: nema ključeva, nema pravih konektora, a plaćanja i objave su simulatori.
- Pregled ne koristi nijednu tajnu iz GitHub-a. Svaki Codespace pravi sopstvene nasumične tajne.

## 7. Ispravke u ovom auditu

| # | Problem | Ispravka | Regresioni test |
|---|---|---|---|
| 1 | Aplikaciona uloga je mogla da menja `schema_migrations` | Migracija `003_tighten_grants.sql` | `tenancy.test.ts` |
| 2 | Kolačić sesije bez `Secure` i preko HTTPS-a | `Secure` kada je `MM_API_ORIGIN` https | `auth.test.ts` |
| 3 | Link ka simulatoru plaćanja i CSP sajtova su imali zakucan `http://localhost:4000` (pukao bi iza HTTPS proksija) | Nova postavka `MM_API_ORIGIN` | `commerce_sites.test.ts` |
| 4 | Postgres socket putanja > 107 bajtova je rušila pokretanje u dubokim direktorijumima | `scripts/db.sh` prelazi na kratak `/tmp` direktorijum | Proveren čist checkout |

## 8. Rizici koje treba rešiti pre bilo kakvog rada sa stvarnim podacima

1. **Ograničenje zahteva je u memoriji**, a `trustProxy` je isključen. Iza proksija svi korisnici dele jednu IP adresu, pa jedan može da zaključa prijavu ostalima. Treba deljeno skladište (npr. Postgres) i ispravno podešen proksi.
2. **Nema verifikacije email-a, resetovanja lozinke ni dvofaktorske prijave.** Registracija je otvorena.
3. **Simulator plaćanja mora biti isključen.** Svako ko zna referencu plaćanja može da ga označi kao plaćeno. To je namerno za demo, ali je nedopustivo u produkciji.
4. **ZZPL/GDPR:**
   - nema brisanja ni anonimizacije podataka kupca na zahtev;
   - nema definisanih rokova čuvanja;
   - nema obrade zahteva ispitanika;
   - tekst o privatnosti na sajtovima je šablon i treba ga pregledati sa pravnikom.
5. **Nema rezervnih kopija ni oporavka baze.**
6. **`owners` i `sessions` bez RLS-a:** razmotriti da im se pristupa samo kroz `SECURITY DEFINER` funkcije.
7. **Nema nezavisnog penetracionog testa.** Ovaj audit je pregled koda i testova, ne spoljni test.
8. **Zavisnosti:** treba uvesti redovnu automatsku proveru ranjivosti (`pnpm audit`, `pip-audit`). U ovom auditu nije pokretana jer bi slala spisak paketa spoljnim servisima.
9. **Logovi:** treba definisati šta se loguje i koliko se čuva, i proveriti da u logove ne ulaze lični podaci.
