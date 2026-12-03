# Audit posle MVP-a

| Polje | Vrednost |
|---|---|
| Datum | 2026-12-03 |
| Repozitorijum | `rodrigomigl54-png/moj-menadzer` (privatni) |
| Grana | `claude/nice-cray-fodtt3` |
| Status | **MVP za pregled i testiranje. Nije odobren za produkciju ni za stvarne podatke.** |

## 1. Rezime

- Ceo MVP (15 sekcija, Website Builder sa 3 vrste sajta, prodavnica, inbox, glas, Business Brain, AI menadžer i 10 agenata, Permission Engine, marketing, kupci, učenje) je ponovo proveren i ima automatske testove.
- **Online pregled:** GitHub Codespaces, pokreće se jednim linkom iz pregledača. Na korisnikovom računaru ne treba ništa instalirati ni pokretati. Detalji su u [`../PREVIEW.md`](../PREVIEW.md).
- **CI na GitHub Actions** gradi i testira projekat iz čistog checkout-a pri svakom push-u. Poseban posao podiže **isti devcontainer kao Codespaces** i proverava da aplikacija, prijava i sajtovi odgovaraju.
- Nađeno je i ispravljeno 4 bezbednosna/infrastrukturna problema i 5 funkcionalnih grešaka (§5). Za svaku postoji regresioni test ili provera.
- Ništa nije plaćeno, nijedan spoljni nalog nije napravljen ni povezan, nema Hugging Face-a, podaci su isključivo sintetički.

Detaljni dokumenti:

| Dokument | Sadržaj |
|---|---|
| [`FEATURE_VERIFICATION_MATRIX.md`](FEATURE_VERIFICATION_MATRIX.md) | Svaka funkcija: radi / delimično / simulirano / nije implementirano / buduća integracija |
| [`SECURITY_AUDIT.md`](SECURITY_AUDIT.md) | 50 tabela i RLS, izolacija, auth, gateway, audit log, rizici pre stvarnih podataka |
| [`VOICE_STATUS.md`](VOICE_STATUS.md) | Šta u glasu radi, šta ne, i zašto |
| [`DEPENDENCY_LICENSE_AUDIT.md`](DEPENDENCY_LICENSE_AUDIT.md) | Licence svih zavisnosti, bez plaćenih komponenti |
| [`KNOWN_LIMITATIONS.md`](KNOWN_LIMITATIONS.md) | Poznata ograničenja MVP-a i online pregleda |

## 2. Izbor online pregleda

Zahtevi: besplatno, bez kartice i probnog perioda, direktno iz GitHub-a, automatsko ažuriranje, cela aplikacija (API + baza + sajtovi + glas).

| Opcija | Ocena | Razlog |
|---|---|---|
| **GitHub Codespaces** | ✅ **Izabrano** | Već postoji GitHub nalog. Besplatna kvota ličnog naloga: 120 core-sati mesečno i 15 GB. Bez dodatog načina plaćanja korišćenje se **blokira**, ne naplaćuje. Pokreće ceo stek (PostgreSQL, API, sajtovi, glasovni servis) iz `.devcontainer/` |
| GitHub Pages | ❌ | Samo statički fajlovi. Nema servera ni baze, pa aplikacija ne bi radila |
| Render (free) | ❌ | Traži novi nalog. Besplatni Postgres ističe posle 30 dana, servis se uspavljuje posle 15 min, jedan port, nema UDP-a |
| Railway, Fly.io, Koyeb i slični | ❌ | Novi nalog; trajno besplatni nivoi su ograničeni ili traže karticu |

Izvori (proveravani 2026-12-03):
- [About billing for GitHub Codespaces](https://docs.github.com/en/billing/managing-billing-for-your-products/managing-billing-for-github-codespaces/about-billing-for-github-codespaces)
- [GitHub Codespaces billing](https://docs.github.com/en/billing/concepts/product-billing/github-codespaces)
- [Setting your timeout period](https://docs.github.com/en/codespaces/setting-your-user-preferences/setting-your-timeout-period-for-github-codespaces)
- [Forwarding ports in your codespace](https://docs.github.com/en/codespaces/developing-in-a-codespace/forwarding-ports-in-your-codespace)
- [Introduction to dev containers](https://docs.github.com/en/codespaces/setting-up-your-project-for-codespaces/adding-a-dev-container-configuration/introduction-to-dev-containers)
- [Render — Deploy for free](https://render.com/docs/free)

**Šta nije potpuno rešeno:**
- Codespaces nije stalno uključen javni sajt: pokreće se na zahtev i gasi posle 30 min neaktivnosti.
- Linkovi su privatni i rade samo vlasniku Codespace-a.
- Glasovna veza (WebRTC/UDP) verovatno neće raditi u Codespaces-u.
- Ovo okruženje ne može samo da pokrene Codespace. Prvo stvarno pokretanje radi korisnik. Isti devcontainer je proveren u CI-ju (§3).

## 3. Testovi koji su stvarno izvršeni

### 3.1 GitHub Actions (čist checkout, ne-root korisnik)

| Pokretanje | Posao | Rezultat |
|---|---|---|
| `57611d5` | Build + testovi (job 144503876554) | ✅ typecheck; secret scan; **server 108/108**; glas unit **16/16**; glas E2E **17/17**; pregledač E2E **18/18** |
| `58f3de6` | Devcontainer (job 144508855299) | ✅ `onCreateCommand` (apt, baza, migracije, demo podaci, glas, build) → `postStartCommand` → health `online-preview`, prijava 200, sajt „Salon Lavanda", aplikacija → **„DEVCONTAINER OK"** |
| `58f3de6` | Build + testovi (job 144508854685) | ❌ `setup-node@v5` je tražio `pnpm` pre instalacije (automatski keš). Ispravljeno u `78d52d4` |
| `78d52d4` | Oba posla | Devcontainer ✅; testovi prekinuti jer je stigao noviji push (`cancel-in-progress`) |
| `18ac750` | Oba posla | ✅ vidi §3.3 |

### 3.2 Lokalno (razvojno okruženje u oblaku, ne korisnikov računar)

- Server testovi: **110/110** (posle bezbednosnih ispravki i novih regresionih testova).
- Čist klon u novom direktorijumu: `scripts/preview/install.sh` + `start.sh` uspešno.
- `start.sh` sa simuliranim Codespaces imenom (`CODESPACE_NAME=demo-cs`):
  - health `online-preview`;
  - prijava sa adrese pregleda → 200, sa tuđe adrese → 403;
  - link ka simulatoru plaćanja i povratak koriste `https://demo-cs-4000.app.github.dev` / `-4100`.
- Pregledač E2E u CI režimu: **18/18**.
- 32 snimka ekrana (desktop 1440 px, tablet 820 px, telefon 390 px) svih 15 sekcija, Website Builder-a, 3 sajta, korpe, simulatora plaćanja i chata.

### 3.3 Poslednje CI pokretanje

Commit `18ac750`, 2026-12-03, oba posla ✅:

| Posao | Job | Rezultat |
|---|---|---|
| Build + testovi | 144513539206 | typecheck (server + web) ✅; secret scan OK; **server 110/110** (8 fajlova); glas unit **16/16**; glas E2E **17 prošlo / 0 palo**; pregledač E2E **18 prošlo / 0 palo / 0 preskočeno** |
| Online pregled (devcontainer) | 144513540181 | Instalacija + pokretanje kao u Codespaces-u → **„DEVCONTAINER OK: API, prijava, sajt i aplikacija odgovaraju"** |

## 4. Novi regresioni testovi u ovom auditu

| Test | Šta štiti |
|---|---|
| `tenancy.test.ts` → „database security posture" | Svaka tabela sa `business_id` ima RLS i politiku; tačno 4 tabele su bez RLS-a; aplikaciona uloga nije superuser/BYPASSRLS; nema prava nad `schema_migrations`, `INSERT` u `industry_knowledge`, `UPDATE/DELETE` na `audit_events` |
| `tenancy.test.ts` | Podmetnut `business_id` vraća 0 redova; upis u tuđi biznis odbija RLS; tuđ vlasnik dobija 404 |
| `auth.test.ts` | Kolačić sesije ima `Secure` preko HTTPS-a |
| `commerce_sites.test.ts` | Link plaćanja koristi javni API origin; CSP `form-action` dozvoljava povratak; nacrt je označen „NACRT" |
| `modules.test.ts` → „online preview mode" | Health režim i napomena o glasu u pregledu |
| `units.test.ts` | `simulatedOutcomes` (ispravka pomeranja sa predznakom) |

## 5. Greške nađene i ispravljene

| # | Vrsta | Problem | Ispravka |
|---|---|---|---|
| 1 | Bezbednost | Aplikaciona uloga je mogla da menja `schema_migrations` | Migracija `003_tighten_grants.sql` |
| 2 | Bezbednost | Kolačić sesije bez `Secure` preko HTTPS-a | `Secure` kada je `MM_API_ORIGIN` https |
| 3 | Pregled | Zakucan `http://localhost:4000` u linku plaćanja i CSP-u sajtova | `MM_API_ORIGIN` |
| 4 | Infrastruktura | Predugačka putanja Postgres socket-a rušila je pokretanje | `scripts/db.sh` |
| 5 | Funkcija | CSP simulatora plaćanja blokirao je povratak na sajt | `form-action` dozvoljava host sajtova |
| 6 | Funkcija | Sekcija „AI modeli i glas" pucala je na prikazu obrta glasovne sesije | Ispravan prikaz liste |
| 7 | Funkcija | Sintetički rezultati kampanja su mogli biti negativni (pomeranje sa predznakom) | `>>>` + izdvojena funkcija sa testom |
| 8 | Funkcija | Nacrt sajta je bio pogrešno označen kao „PREDLOG DIZAJNA" | Oznaka „NACRT vN" |
| 9 | Operativa | Dev skripta je ostavljala procese posle zaustavljanja; očekivan 503 je punio log stack trace-om | Grupa procesa; log samo za neočekivane greške |

## 6. Šta ostaje (nije deo ovog zadatka)

- Rizici pre stvarnih podataka: [`SECURITY_AUDIT.md`](SECURITY_AUDIT.md) §8.
- Odluke koje čekaju vlasnika (LLM, STT, hosting, domen, plaćanja, kanali): `docs/20_DECISIONS_AND_OPEN_QUESTIONS.md`.
- Prvo stvarno pokretanje Codespace-a i ocena izgleda od strane vlasnika.
