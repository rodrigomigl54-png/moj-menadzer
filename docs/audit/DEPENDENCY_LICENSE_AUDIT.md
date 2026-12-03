# Audit zavisnosti i licenci

| Polje | Vrednost |
|---|---|
| Datum | 2026-12-03 |
| Metod | `pnpm licenses list --prod` (iz lokalno instaliranih paketa), metapodaci Python paketa u `services/voice/.venv`, `dpkg` za sistemske pakete. Ništa nije poslato spoljnim servisima |
| Zaključak | Sve zavisnosti su besplatne i open-source. **Nema plaćenih biblioteka ni servisa.** GPL/LGPL komponente rade kao zasebni procesi ili dinamičke biblioteke (ADR-008). Za komercijalnu distribuciju potreban je pravni pregled (§5) |

## 1. Aplikacija (Node.js) — produkcione zavisnosti

Direktne: `fastify`, `@fastify/cookie`, `@fastify/formbody`, `@fastify/multipart`, `@fastify/static`, `pg`, `zod` (server); `react`, `react-dom`, `react-router-dom` (veb aplikacija).

| Licenca | Broj paketa (sa tranzitivnim) | Primeri |
|---|---|---|
| MIT | 79 | fastify i @fastify/*, pg, zod, react, react-router |
| ISC | 6 | fastq, semver, split2, pg-int8 |
| BSD-3-Clause | 3 | fast-uri, light-my-request, secure-json-parse |
| BlueOak-1.0.0 | 6 | glob, lru-cache, minimatch (permisivna) |

Razvojne zavisnosti (nisu deo izvršne aplikacije): TypeScript (Apache-2.0), Vite (MIT), vitest (MIT), tsx (MIT), @vitejs/plugin-react (MIT). Playwright (Apache-2.0) se instalira samo u CI-ju.

Nema GPL/AGPL licenci u Node.js stablu.

## 2. Glasovni servis (Python, PyPI)

| Paket | Verzija | Licenca |
|---|---|---|
| aiortc | 1.17.2 | BSD-3-Clause |
| aioice | 0.15.1 | BSD-3-Clause |
| av (PyAV) | 19.0.2 | BSD-3-Clause; **u wheel paketu dolaze FFmpeg biblioteke (LGPL-2.1+)**, dinamički povezane |
| aiohttp | 3.14.5 | Apache-2.0 AND MIT |
| numpy | 2.5.5 | BSD-3-Clause (+ 0BSD, MIT, Zlib za delove) |
| onnxruntime | 1.32.0 | MIT |
| silero-vad | 6.3 | MIT; koristi se samo priloženi ONNX model, bez PyTorch-a |
| cryptography | 51.0.0 | Apache-2.0 OR BSD-3-Clause |
| pyOpenSSL | 26.5.1 | Apache-2.0 |
| pylibsrtp | 1.1.0 | BSD-3-Clause |
| protobuf | 7.36.2 | BSD-3-Clause |
| ostali (aiosignal, attrs, cffi, dnspython, flatbuffers, frozenlist, google-crc32c, idna, ifaddr, multidict, packaging, propcache, pycparser, pyee, typing_extensions, yarl, aiohappyeyeballs) | — | Apache-2.0 / MIT / BSD / ISC / PSF / MIT-0 |

Model: Silero VAD ONNX (MIT), dolazi u PyPI paketu `silero-vad`. **Ništa nije preuzeto sa Hugging Face-a.**

## 3. Sistemski programi

| Program | Licenca | Napomena |
|---|---|---|
| PostgreSQL 16 | PostgreSQL License (permisivna) | Lokalna baza |
| espeak-ng 1.51 | **GPL-3.0** | Poziva se kao **zaseban proces** (stdin/stdout), nije linkovan u kod (ADR-008) |
| Node.js 22 | MIT | |
| Python 3 | PSF | |

## 4. Servisi

| Servis | Trošak | Status |
|---|---|---|
| GitHub (repozitorijum, Actions, Codespaces) | U okviru besplatne kvote ličnog naloga; bez načina plaćanja korišćenje se **blokira**, ne naplaćuje | Koristi se |
| Svi drugi (LLM, STT/TTS, hosting, domeni, plaćanja, društvene mreže) | — | **Ne koristi se.** Svi su simulirani ili isključeni |

## 5. Otvorena pitanja za pravni pregled (pre komercijalne upotrebe)

1. **espeak-ng (GPL-3.0):** zasebni proces je uobičajeno prihvatljiv, ali kod distribucije kao proizvoda treba proveriti obaveze (izvorni kod espeak-ng, obaveštenja).
2. **FFmpeg u PyAV (LGPL):** obaveze za dinamičko povezivanje (obaveštenje, mogućnost zamene biblioteke).
3. **BlueOak-1.0.0:** permisivna, ali ređa licenca — dodati u spisak prihvaćenih licenci.
4. Uvesti automatsku proveru licenci i ranjivosti u CI pre produkcije.
