# Status govorne komunikacije (Voice)

| Polje | Vrednost |
|---|---|
| Datum | 2026-12-03 |
| Komponenta | `services/voice` (Python), API rute `modules/voice`, UI „AI modeli i glas" i dugme 🎙 na sajtu |
| Kratko | **Prenos zvuka, detekcija govora, prekidanje, tišina i mikrofon rade i testirani su.** **Srpski govor se još ne razume (nema STT-a)**, a izgovor je robotski (espeak-ng) |

## 1. Šta postoji i kako je provereno

| Deo | Tehnologija (licenca) | Status | Kako je provereno |
|---|---|---|---|
| Prenos zvuka pregledač ↔ server | WebRTC, aiortc (BSD-3) | ✅ Radi | `selftest.py`: pravi WebRTC klijent → zvuk pozdrava stiže (50 okvira od 20 ms) — lokalno **i u CI-ju na GitHub-u** |
| Signalizacija | SDP preko API-ja; glasovni servis traži token `x-mm-voice-token` | ✅ | Test: poziv bez tokena → 401 |
| Detekcija govora (VAD) | Silero VAD ONNX iz PyPI paketa (MIT), `onnxruntime` (MIT); rezervni energetski VAD | ✅ | Unit testovi (16) + selftest: početak i kraj govora |
| Prekidanje asistenta (barge-in) | VAD tokom govora asistenta zaustavlja reprodukciju | ✅ | selftest „barge-in" |
| Tišina | Posle 15 s ponovni upit, posle 45 s kraj razgovora (podesivo) | ✅ | selftest „tišina → ponovni upit", „duga tišina → kraj" |
| Kontrola mikrofona | Isključen mikrofon se ne obrađuje | ✅ | selftest |
| Kucani unos tokom poziva | Kanal podataka `events` | ✅ | selftest + E2E u pregledaču |
| Glas u aplikaciji vlasnika | Sekcija „AI modeli i glas" | ✅ | E2E (Chromium sa lažnim mikrofonom) |
| Glas na sajtu | Dugme 🎙 (uključuje se u Website Builder-u) | ✅ | E2E: uključivanje + povezivanje |
| Sesije u bazi (obrti, status) | `voice_sessions` (RLS) | ✅ | selftest |
| **Sinteza govora (TTS), srpski** | espeak-ng `sr` (GPL-3, poseban proces) | 🟡 **Radi, ali zvuči robotski** | Tehnički proveren zvuk; razumljivost **nije** ocenio čovek |
| **Prepoznavanje govora (STT), srpski** | Adapter `MM_VOICE_STT_CMD`; podrazumevano „nije aktivan" | ⛔ **Nije aktivno** | Korisnik dobija jasnu poruku i može da kuca |
| Telefonija (PSTN) | — | ⛔ Van obima MVP-a | — |
| Jezički model za odgovore | — | ⛔ Odgovori su deterministički | — |

## 2. Zašto nema srpskog STT-a

Nijedan model nije preuzet ni instaliran:
- Najčešći izvor (Hugging Face) je zabranjen pravilom 2.2.
- Nisam našao besplatan, offline srpski STT model sa proverenom licencom i preuzimanjem koje ne ide preko Hugging Face-a.

Adapter je spreman: kada vlasnik odobri lokalni model (npr. na sopstvenom serveru) ili plaćeni servis (odluka D-04/D-05), dovoljno je podesiti `MM_VOICE_STT_CMD`.

## 3. Glasovni uzorak `naracija_test.mp3`

- Urađena je samo tehnička analiza (vidi `docs/research/VOICE_SAMPLE_EVALUATION.md`).
- **Nije korišćen, nije kloniran, nije poslat nikome i nije u Git-u.**
- Ima jake znake da je sintetički, a prava korišćenja su nepoznata (Q-02).
- Ne tvrdim da odgovara srpskom jeziku.

## 4. Glas u online pregledu (GitHub Codespaces)

- GitHub Codespaces prosleđuje samo HTTP(S), a WebRTC zvuk koristi UDP direktno do servera. Zato se u online pregledu glasovna veza **verovatno neće uspostaviti**.
- Interfejs je vidljiv i jasno piše ovo ograničenje (napomena u sekciji „AI modeli i glas").
- **Nisam mogao da proverim ponašanje u samom Codespace-u.** Ovo okruženje ne može da pokrene Codespace.
- Zaključak se zasniva na tome da GitHub dokumentuje samo HTTP/HTTPS prosleđivanje portova.
- Ista funkcionalnost je dokazano ispravna u CI-ju na GitHub-u (vidi §1).

Da bi glas radio u online pregledu, bio bi potreban TURN server (relej za WebRTC) ili hosting koji propušta UDP. To nije besplatno bez novog naloga, pa traži odobrenje vlasnika.

## 5. Šta je potrebno za upotrebljiv srpski glas

1. Odluka o STT-u: lokalni model na serveru ili plaćeni servis (troškovi i privatnost).
2. Odluka o TTS glasu: kvalitetniji srpski glas sa jasnom licencom.
3. Za rad preko interneta: TURN server ili hosting sa UDP-om, i HTTPS domen.
4. Test razumljivosti sa stvarnim slušaocima.
