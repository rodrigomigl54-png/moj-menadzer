# Online pregled Moj Menadžera (GitHub Codespaces)

> **Ne koristi se više (odluka vlasnika).** Pregled se radi isključivo kao statički demo na GitHub Pages — vidi [DEMO_GITHUB_PAGES.md](DEMO_GITHUB_PAGES.md). Ovaj dokument je zadržan samo kao zapis ranijeg pristupa; Codespaces ne treba pokretati.

Ovo je **demo okruženje**: samo sintetički podaci. Kanali, plaćanja i objave su simulirani; ništa se ne šalje stvarnim kupcima i ništa se ne naplaćuje.

## Otvaranje

1. Otvorite link (morate biti prijavljeni na GitHub):
   **https://codespaces.new/rodrigomigl54-png/moj-menadzer?ref=claude/nice-cray-fodtt3&quickstart=1**
2. Kliknite **„Create new codespace"**. Ako već postoji, ponuđeno je „Resume" — izaberite ga.
3. Sačekajte. Prvi put traje **oko 5 minuta**: instalira se baza i ubacuju se demo podaci. Kasnije oko 1 minut.
4. Aplikacija se sama otvori u novoj kartici. Ako ne:
   - u Codespace-u otvorite karticu **„Ports"** (Portovi);
   - kod reda **4000 — „Moj Menadžer — aplikacija"** kliknite ikonicu globusa („Open in Browser").
5. Prijava (samo za ovo demo okruženje):
   - **Email:** `demo@mojmenadzer.local`
   - **Lozinka:** `Demo-lozinka-2026!`
   - Drugi demo nalog za proveru izolacije: `drugi@mojmenadzer.local` sa istom lozinkom.

Generisani sajtovi (port **4100**):
- `…-4100.app.github.dev/s/salon-lavanda/` — uslužni biznis
- `…-4100.app.github.dev/s/basta-i-dom/` — prodavnica fizičkih proizvoda (korpa i simulator plaćanja)
- `…-4100.app.github.dev/s/ucionica-plus/` — digitalni proizvodi

Do njih se stiže i iz aplikacije: **Sajt → „Objavljeni sajt ↗"**.

## Šta treba znati

- **Linkovi su privatni:** rade samo kada ste prijavljeni na GitHub kao vlasnik Codespace-a.
- **Uspavljivanje:** posle 30 minuta bez aktivnosti Codespace se zaustavlja. Ponovno otvaranje linka ga pokreće (~1 minut).
- **Besplatno:** GitHub Free uključuje 120 core-sati mesečno (≈ 60 sati na 2-core mašini) i 15 GB skladišta. Bez dodatog načina plaćanja GitHub **blokira** dalje korišćenje kada se kvota potroši; ne naplaćuje. Potrošnju vidite na GitHub → Settings → Billing.
- Codespace koji ne koristite možete obrisati na https://github.com/codespaces. Podaci tog demo okruženja se brišu, a sledeći dobija sveže demo podatke.
- **Glas:** interfejs je vidljiv, ali glasovna veza (WebRTC zvuk) verovatno neće raditi, jer Codespaces prosleđuje samo HTTP(S). Glasovna funkcionalnost je proverena automatskim testovima.
- **Ažuriranje:** pri svakom pokretanju Codespace povlači najnovije izmene sa grane `claude/nice-cray-fodtt3`.

## Za tehnički pregled

| Deo | Gde |
|---|---|
| Konfiguracija Codespace-a | `.devcontainer/devcontainer.json` |
| Instalacija (jednom) | `scripts/preview/install.sh` |
| Pokretanje (svaki put) | `scripts/preview/start.sh`; logovi u `.local/server.log` i `.local/voice.log` |
| Automatski testovi na GitHub-u | `.github/workflows/ci.yml` |
