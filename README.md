# moj-menadzer

**Moj Menadžer** — AI operativni sistem za mala preduzeća (početno tržište: Srbija).

> Status: **lokalni MVP — implementiran i testiran, radi samo na `localhost`.** Ništa nije javno objavljeno, nijedan plaćeni servis nije aktiviran, svi spoljni kanali i plaćanja su **simulatori**, a svi podaci su sintetički. Detalji: [docs/STATUS.md](docs/STATUS.md).

> **Demo u pregledaču (Faza 1):** statički demo sa 7 osnovnih modula (bez backend-a, podaci samo u pregledaču, sintetički) — opis, status objave na GitHub Pages i ograničenja: [docs/DEMO_GITHUB_PAGES.md](docs/DEMO_GITHUB_PAGES.md). Planirana adresa: `https://rodrigomigl54-png.github.io/moj-menadzer/` (još nije objavljeno — repozitorijum je privatan). Raniji Codespaces pregled ([docs/PREVIEW.md](docs/PREVIEW.md)) se više ne koristi. Audit posle MVP-a: [docs/audit/POST_MVP_AUDIT.md](docs/audit/POST_MVP_AUDIT.md).

## Šta je u repozitorijumu

| Putanja | Sadržaj |
|---|---|
| `apps/server` | API (Fastify 5, TypeScript), PostgreSQL migracije sa RLS, agenti, action gateway, host generisanih sajtova (:4100), simulator plaćanja, testovi (`test/`) |
| `apps/web` | Aplikacija za vlasnika (React 19): 15 sekcija, svetla/tamna tema, prilagođeno telefonu; `src/demo` + `demo/` — statički demo za GitHub Pages |
| `services/voice` | Glasovni servis (Python, aiortc WebRTC, Silero VAD, espeak-ng TTS, STT adapter) |
| `tests/e2e` | E2E testovi u pregledaču (Playwright + Chromium) |
| `scripts` | `setup.sh`, `dev.sh`, `db.sh`, `voice*.sh`, `check-secrets.sh` |

## Pokretanje (lokalno, za programere — nije potrebno za pregled)

Potrebno: Node.js ≥ 22, pnpm 10, PostgreSQL 16 binarni fajlovi (`initdb`, `pg_ctl`, `psql` u `PATH`), OpenSSL. Za glas (opciono): Python ≥ 3.11 i `espeak-ng`.

```bash
bash scripts/setup.sh
```

`setup.sh` pravi `.env` sa nasumičnim tajnama, instalira zavisnosti, pokreće lokalnu bazu (127.0.0.1:54329), primenjuje migracije i ubacuje sintetičke demo podatke.

```bash
pnpm voice:setup
```

(Opciono) instalira glasovni servis u `services/voice/.venv` — samo PyPI paketi, bez Hugging Face-a.

```bash
pnpm dev
```

Pokreće bazu, API (:4000), host sajtova (:4100), glasovni servis (:4300, ako je instaliran) i Vite (:5173). Ctrl+C zaustavlja sve.

Otvorite http://localhost:5173 (ili http://localhost:4000 posle `pnpm build`). Demo sajtovi: http://localhost:4100/s/salon-lavanda/, `/s/basta-i-dom/`, `/s/ucionica-plus/`.

### Demo nalozi (sintetički, postoje samo u lokalnoj bazi)

| Nalog | Lozinka | Namena |
|---|---|---|
| `demo@mojmenadzer.local` | `Demo-lozinka-2026!` | 3 sintetička biznisa (Salon Lavanda — usluge; Bašta i Dom — fizička prodavnica; Učionica Plus — digitalni proizvodi) |
| `drugi@mojmenadzer.local` | `Demo-lozinka-2026!` | Drugi vlasnik (Restoran Kod Mosta) — za proveru izolacije podataka |

### Testovi

| Komanda | Šta proverava |
|---|---|
| `pnpm test` | Unit + integracioni testovi servera (zasebna baza `moj_menadzer_test`; skripta odbija bazu čije ime ne završava na `_test`) |
| `pnpm test:voice` | Python unit testovi + E2E WebRTC test glasovnog servisa (zaustavite `pnpm voice` pre toga) |
| `pnpm test:e2e` | Pregledač (Chromium): prijava, 15 sekcija, odobrenja, Website Builder, korpa → simulator plaćanja, chat i glas na sajtu, tema, telefon, hitno zaustavljanje, izolacija. Zahteva pokrenut stek i `pnpm build` |
| `pnpm test:demo` | Unit testovi statičkog demo-a (podaci, sajt, agenti po pravilima) |
| `pnpm build:demo` + `pnpm test:demo:e2e` | Build statičkog demo-a i E2E u pregledaču nad tim build-om (15 obaveznih provera, bez mrežnih zahteva van lokalnog servera) |
| `pnpm typecheck` | TypeScript provere |
| `pnpm check:secrets` | Provera da nijedna tajna ili medijski fajl nisu za commit |

Za čist E2E: `pnpm db:reset && pnpm migrate && pnpm seed`, pa `pnpm build` i `pnpm start` (+ `pnpm voice`).

### Promenljive okruženja (`.env`, nikad se ne commit-uje)

| Promenljiva | Značenje |
|---|---|
| `MM_PG_PORT`, `MM_PG_ADMIN_PASSWORD`, `MM_DB_OWNER_PASSWORD`, `MM_DB_APP_PASSWORD`, `MM_DB_NAME`, `MM_DB_TEST_NAME` | Lokalni PostgreSQL (vlasnik šeme i aplikaciona uloga bez zaobilaženja RLS-a) |
| `MM_MASTER_KEY` | 32-bajtni ključ (base64) za AES-256-GCM šifrovanje tajni integracija |
| `MM_PAYMENT_SIM_SECRET` | HMAC tajna za potpis webhook-ova simulatora plaćanja |
| `MM_VOICE_TOKEN` | Zajednički token API ↔ glasovni servis |
| `MM_API_PORT`, `MM_SITES_PORT`, `MM_VOICE_PORT`, `MM_WEB_ORIGIN`, `MM_SITES_ORIGIN` | Portovi i dozvoljeni origin-i (samo localhost) |
| `MM_OLLAMA_URL` | Opcioni lokalni model (prihvata se samo localhost URL) |
| `MM_STORAGE_DIR` | Lokalni direktorijum za fajlove (van web root-a, ignorisan u Git-u) |
| `MM_VOICE_STT_CMD` / `MM_VOICE_TTS_CMD` | Opcione lokalne komande za STT/TTS (podrazumevano: STT nije aktivan, TTS = espeak-ng) |
| `MM_VOICE_REPROMPT_S`, `MM_VOICE_HANGUP_S`, `MM_VOICE_MAX_SESSIONS`, `MM_VOICE_ESPEAK_VOICE`, `MM_VOICE_ESPEAK_SPEED`, `MM_VOICE_VAD_MODEL` | Podešavanja glasa (tišina → ponovni upit / kraj, ograničenje sesija, glas i brzina espeak-a, putanja VAD modela) |

## Dokumentacija

| Dokument | Sadržaj |
|---|---|
| [docs/STATUS.md](docs/STATUS.md) | Trenutni status projekta |
| [docs/PHASE_0_INSPECTION_REPORT.md](docs/PHASE_0_INSPECTION_REPORT.md) | Inspekcija repozitorijuma, okruženja, licenci i API-ja |
| [docs/research/VOICE_SAMPLE_EVALUATION.md](docs/research/VOICE_SAMPLE_EVALUATION.md) | Evaluacija glasovnog uzorka |
| [docs/00_PROJECT_VISION.md](docs/00_PROJECT_VISION.md) | Vizija |
| [docs/01_PRODUCT_REQUIREMENTS.md](docs/01_PRODUCT_REQUIREMENTS.md) | Zahtevi |
| [docs/02_MVP_SCOPE.md](docs/02_MVP_SCOPE.md) | MVP obim i faze |
| [docs/03_USER_FLOWS.md](docs/03_USER_FLOWS.md) | Korisnički tokovi |
| [docs/04_SYSTEM_ARCHITECTURE.md](docs/04_SYSTEM_ARCHITECTURE.md) | Arhitektura |
| [docs/05_DATABASE_DESIGN.md](docs/05_DATABASE_DESIGN.md) | Baza podataka |
| [docs/06_AI_ORCHESTRATION.md](docs/06_AI_ORCHESTRATION.md) | AI orkestracija i modeli |
| [docs/07_AGENT_SPECIFICATION.md](docs/07_AGENT_SPECIFICATION.md) | Agenti |
| [docs/08_PERMISSION_SYSTEM.md](docs/08_PERMISSION_SYSTEM.md) | Dozvole i politike |
| [docs/09_BUSINESS_BRAIN.md](docs/09_BUSINESS_BRAIN.md) | Business Brain |
| [docs/10_LEARNING_MEMORY.md](docs/10_LEARNING_MEMORY.md) | Memorija učenja |
| [docs/11_WEBSITE_BUILDER.md](docs/11_WEBSITE_BUILDER.md) | Website Builder |
| [docs/12_ECOMMERCE.md](docs/12_ECOMMERCE.md) | E-commerce |
| [docs/13_VOICE_WEBRTC.md](docs/13_VOICE_WEBRTC.md) | Glas (WebRTC) |
| [docs/14_CONNECTOR_FRAMEWORK.md](docs/14_CONNECTOR_FRAMEWORK.md) | Konektori |
| [docs/15_SOCIAL_COMMUNICATION.md](docs/15_SOCIAL_COMMUNICATION.md) | Komunikacija i saglasnost |
| [docs/16_SECURITY_PRIVACY.md](docs/16_SECURITY_PRIVACY.md) | Bezbednost i privatnost |
| [docs/17_UI_UX_DESIGN_SYSTEM.md](docs/17_UI_UX_DESIGN_SYSTEM.md) | UI/UX |
| [docs/18_TESTING_STRATEGY.md](docs/18_TESTING_STRATEGY.md) | Testiranje |
| [docs/19_DEPLOYMENT_AND_OPERATIONS.md](docs/19_DEPLOYMENT_AND_OPERATIONS.md) | Pokretanje i operacije |
| [docs/20_DECISIONS_AND_OPEN_QUESTIONS.md](docs/20_DECISIONS_AND_OPEN_QUESTIONS.md) | Odluke i otvorena pitanja |

## Pravila repozitorijuma

- Bez tajni (API ključevi, lozinke, tokeni) u kodu ili istoriji.
- Bez medijskih fajlova (audio, video) i podataka kupaca u Git-u.
- Samo sintetički test podaci dok vlasnik ne odobri drugačije.
