# Statički demo (GitHub Pages) — Faza 1: funkcionalni osnovni MVP kostur

**Ciljna adresa:** https://rodrigomigl54-png.github.io/moj-menadzer/

> **MOJ MENADŽER — MVP DEMO.** Demonstraciona verzija sa sintetičkim podacima. Nije povezana sa stvarnim poslovnim sistemima.

Demo je prava interaktivna aplikacija koja radi u pregledaču, a ne prezentaciona stranica. Ne koristi backend ni bazu i ne otvara nijednu mrežnu vezu. CSP to i tehnički zabranjuje: `connect-src 'none'`, `form-action 'none'`. Svi podaci se čuvaju u `localStorage` pregledača (ključ `mm-demo-v1`).

## Status objave

| Stavka | Stanje |
|---|---|
| Build za Pages | ✅ `pnpm build:demo` pravi `apps/web/dist-demo` sa base putanjom `/moj-menadzer/` |
| Workflow za objavu | ✅ `.github/workflows/pages.yml`: build, testovi, pa objava |
| Objavljeno | ❌ **Nije.** Repozitorijum je privatan. GitHub Pages za privatne repozitorijume zahteva plaćeni plan (Pro/Team/Enterprise), a to krši pravilo budžeta 0 $ |
| Zaštita od troška | Workflow se izvršava samo ako je repozitorijum javan. Dok je privatan, posao se preskače i ne troši Actions minute. CI (`ci.yml`) se pokreće samo ručno |

### Šta vlasnik treba da uradi da bi link proradio

Ovo su odluke koje može doneti samo vlasnik. Asistent ih nije izvršio.

1. **Opcija A — repozitorijum postaje javan.** Ceo kod, dokumentacija i istorija postaju javni. Provera tajni u celoj git istoriji je prošla, ali je to i dalje odluka vlasnika.
   1. Settings → General → Danger Zone → Change visibility → Public.
   2. Settings → Pages → Build and deployment → Source: **GitHub Actions**.
   3. Spojite PR u `main`, ili ručno pokrenite workflow „Pages (statički demo)" (Actions → Run workflow).
2. **Opcija B — poseban javni repozitorijum samo za demo.** Glavni repozitorijum ostaje privatan. Vlasnik pravi novi javni repozitorijum, na primer `moj-menadzer-demo`. Adresa bi tada bila `…github.io/moj-menadzer-demo/`, pa se base putanja menja promenljivom `MM_DEMO_BASE`.

Na javnim repozitorijumima su GitHub Pages i standardni Actions runneri besplatni. Domen, hosting i Codespaces nisu potrebni.

## Šta radi (stvarno, u pregledaču)

| Modul | Funkcije |
|---|---|
| **A. Kontrolna tabla** | Profil, statistike iz demo podataka (usluge, proizvodi, vrednost zaliha, poruke, Business Brain, verzija sajta), zadaci iz preporuka, dnevni pregled, najnovije poruke, aktivni moduli, dnevnik aktivnosti |
| **B. Poslovni profil** | Više profila: pravljenje, prebacivanje i brisanje uz potvrdu. Vrsta poslovanja, naziv, delatnost, slogan, opis, kontakt, adresa, grad, boja brenda, radno vreme po danima. Validacija i oznaka „nesačuvane izmene" |
| **C. Business Brain** | Dodavanje, izmena i brisanje informacija u 6 kategorija (česta pitanja, pravila, zašto mi, ton, kupci, beleške). Pretraga i filter. Podaci iz profila i kataloga prikazani su na jednom mestu |
| **D. Website Builder** | Tri predloga dizajna iz podataka profila, sa pregledom i izborom. Izmena naslova, tekstova i sekcija (dodavanje, uklanjanje, pomeranje, varijante). Boje, fontovi, uglovi i 8 stilova. Usluge i proizvodi iz kataloga. Pregled na računaru, tabletu i telefonu. Komande na srpskom, po pravilima. Verzije: čuvanje, pregled starih i vraćanje. Provera kvaliteta (WCAG kontrast, SEO, sadržaj). Sajt se zaista iscrtava u pregledaču |
| **E. Proizvodi i usluge** | CRUD, kategorije, cena (prazna cena = „na upit"), trajanje, lokalna zaliha −/+, aktivno/neaktivno, pretraga i filter. **Bez korpe, plaćanja i porudžbina** |
| **F. Inbox (demo)** | Sintetički razgovori sa 5 kanala, pretraga i filteri, statusi, predlog odgovora iz Business Brain-a, „Pošalji (simulacija)" i dugme „Simuliraj novi upit". Sve je jasno označeno kao simulacija |
| **G. AI menadžer i dozvole** | Centralni menadžer i 10 specijalizovanih agenata sa statusom (5 aktivnih u demo-u, ostali su označeni kao „sledeća faza"). Režimi Posmatra i Preporučuje, a Autonomno je prikazano kao buduća funkcija i onemogućeno. Preporuke po determinističkim pravilima se odobravaju ili odbacuju; odobrena radnja menja podatke (zaliha, deaktivacija, FAQ, verzija sajta). Hitno zaustavljanje radi lokalno, a pitanja menadžeru dobijaju odgovore po pravilima |
| Opšte | Svetla, tamna i sistemska tema. Prilagođeno telefonu i tabletu. Prazna stanja, potvrde pre brisanja, poruke o uspehu i grešci. Vraćanje demo-a na početno stanje. Direktno otvaranje podstranica (`#/sajt`, a `/moj-menadzer/sajt` se preusmerava) |

### Povezanost modula (proverena testovima)

- Izmena profila (naziv, slogan, opis, grad) odmah se vidi na sajtu. Tekst je povezan preko oznaka `{{naziv}}`, `{{slogan}}`, `{{opis}}` i `{{grad}}`, a vlasnik može da unese i poseban tekst.
- Česta pitanja, pravila i „zašto mi" iz Business Brain-a prikazuju se na sajtu i koriste se u predlozima odgovora u Inbox-u.
- Katalog se prikazuje na sajtu, u Business Brain-u, na kontrolnoj tabli i u preporukama. Proizvod bez zalihe označen je na sajtu, a neaktivna stavka se ne prikazuje.
- Preporuke agenata se računaju iz trenutnih podataka. Odobrena radnja menja podatke i beleži se u dnevnik.

## Šta je simulirano

- **Nema AI modela.** Preporuke, predlozi odgovora, odgovori menadžera i komande u Builder-u rade po pravilima nad unetim podacima. Tamo gde podatka nema, aplikacija to i kaže.
- **Inbox:** nijedan kanal nije povezan i ništa se ne šalje. Imena kupaca su izmišljena („Kupac Demo A." i slično).
- **Sajt se ne objavljuje.** Postoji samo pregled unutar aplikacije, u izolovanom `iframe` okviru (sandbox). Linkovi i forme sa sajta ne izlaze iz pregleda.
- **Podaci** postoje samo u ovom pregledaču. Drugi pregledač ili privatni prozor počinje od početnih podataka.

## Šta je odloženo (nije obrisano iz projekta)

Pravi AI model, autonomni agenti, glas i telefonija (WebRTC, STT, TTS), prave integracije kanala, slanje poruka, marketing kampanje, povezivanje sa backend-om, produkciona baza (Postgres), prava prijava, plaćanja i korpa, objava sajtova.

Backend (`apps/server`), glasovni servis (`services/voice`), postojeća aplikacija (`apps/web/src`, osim `src/demo`) i sva dokumentacija ostaju u repozitorijumu i nisu menjani funkcionalno. Ponašanje je isto, što potvrđuju testovi servera (110) i postojeći E2E (18).

## Arhitektura

- `apps/web/demo/index.html`, `apps/web/vite.demo.config.ts`: poseban Vite ulaz. Build-time CSP dozvoljava samo sopstvene skripte i jednu skriptu pregleda (sha256).
- `apps/web/src/demo/`:
  - `store.ts`: podaci u `localStorage`;
  - `seed.ts`: 3 sintetička biznisa;
  - `site.ts`: adapter Website Builder-a;
  - `recs.ts`: agenti po pravilima;
  - `pages/*`: 7 modula, podešavanja i „Sledeće faze".
- Website Builder ponovo koristi **isti kod kao backend** (`apps/server/src/modules/sites`: generator, renderer, dizajn, NL editor, šema). Taj kod je čist, bez baze i mreže, i u demo-u se izvršava u pregledaču.
- `HashRouter`: podstranice rade na GitHub Pages bez serverskih pravila. `404.html` preusmerava adrese oblika `/moj-menadzer/<stranica>`.

## Komande

```bash
pnpm build:demo
```

Build statičkog demo-a; izlaz ide u `apps/web/dist-demo`.

```bash
pnpm --filter @mm/web dev:demo
```

Lokalni razvoj na adresi http://127.0.0.1:5174/moj-menadzer/.

```bash
pnpm test:demo
```

19 unit testova logike: podaci, sajt, agenti.

```bash
pnpm test:demo:e2e
```

Pregledač (Playwright): 18 koraka nad build-om, od kojih je 15 obaveznih provera.

## Bezbednost

- Bez tajni, ključeva i pravih podataka. Svi kontakti koriste domen `.example`.
- CSP: `default-src 'none'`, `connect-src 'none'`, `form-action 'none'`. Demo tehnički ne može da pošalje podatke nikuda.
- E2E test pada ako aplikacija napravi bilo koji zahtev van lokalnog servera ili ako se u konzoli pojavi greška.
- `<meta name="robots" content="noindex">` i `referrer: no-referrer`.
