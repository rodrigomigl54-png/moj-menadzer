# Voice Sample Evaluation — `naracija_test.mp3`

| Field | Value |
|---|---|
| Version | 1.0 |
| Date | 2026-12-03 |
| Status | Partial evaluation — **sample NOT approved for use** |
| SHA-256 | `21685416e35a714f27d94bfb07edb1d503bf5013cdec8166d4289005d0e60347` |
| Stored in Git? | **No** (media files do not belong in the repository) |

## 1. Purpose

Decide whether the owner-supplied English voice sample can serve as the voice of the Moj Menadžer voice agents, as required by the Master Prompt §10. Decoding the file is not enough; each criterion below has a status.

## 2. Method

Tools: `ffprobe`, `ffmpeg` filters `ebur128`, `astats`, `silencedetect`, high-pass energy bands and a spectrogram. No speech-recognition or TTS model could be run, because model downloads (Hugging Face and others) are blocked in the current development environment.

## 3. Measurements

| Property | Value | Assessment |
|---|---|---|
| Container / codec | MP3 (MPEG-1 Layer III), 160 kb/s CBR | OK |
| Sample rate / channels | 24 000 Hz, mono | Adequate for voice; typical TTS output rate |
| Duration | 64.1 s | Short but usable for a listening test; too short to be a "voice dataset" |
| Encoder tag | `Lavf60.16.100` (ffmpeg 6.1) | File was re-encoded by ffmpeg; original source metadata stripped |
| Full decode with `-xerror` | No errors | **File integrity: PASS** |
| Integrated loudness | −20.8 LUFS | Slightly quiet vs. −16 / −19 LUFS voice targets; easy to normalise |
| Loudness range | 5.3 LU | Consistent level |
| True peak | −0.4 dBTP | Very close to 0 dBFS; risk of inter-sample clipping after re-encoding. No clipped runs (flat factor 0, peak count 2) |
| DC offset | −0.00007 | Negligible |
| Noise floor between phrases | −∞ dB (digital silence) | **No room tone, no background noise** |
| Pauses ≥ 0.25 s at −45 dB | 18 pauses, 12.1 s total, longest 0.96 s | Regular, evenly-spaced phrasing |
| Spectral content | Energy up to ≈ 11.5 kHz (Nyquist); −41 dB above 4 kHz, −60 dB above 10 kHz | Full-band for 24 kHz; no audible band-limiting or codec artefact visible in spectrogram |

## 4. Interpretation

1. **Technical quality is good**: clean, consistent, no noise, no clipping, no distortion visible.
2. **Strong indicators that the sample is synthetic (AI-generated), not a human recording**: 24 kHz mono output, perfect digital silence between phrases, extremely regular phrase spacing, no room acoustics. This is an inference, not a proof — the owner must confirm the origin.
3. If the sample is synthetic, its **rights belong to the terms of the service that generated it** (and of the voice it was modelled on). If it is a human recording, a **written consent / licence from the speaker** is required. Neither is known.

## 5. Criterion-by-criterion status

| Criterion (Master Prompt §10) | Status | Notes |
|---|---|---|
| File integrity | **Pass** | Decodes fully, no errors |
| Audio quality | **Pass (technical)** | Clean, consistent; loudness normalisation recommended |
| Noise and distortion | **Pass** | None detected |
| Speech intelligibility | **Not tested** | Requires STT transcription and/or human listening test; STT models could not be downloaded |
| Suitability for selected voice technology | **Unresolved** | Depends on whether a licensed, commercially usable voice-cloning or speaker-adaptation model exists for Serbian (none verified yet). A 64 s sample is short for fine-tuning |
| Serbian-language capability | **Fail (as is)** | The sample is English. An English voice cannot be assumed to produce natural Serbian speech; cross-lingual cloning typically yields an English accent and wrong prosody in Serbian |
| Voice consistency | **Pass (single sample)** | Consistent within the file; consistency across generated output untestable without a model |
| Streaming suitability | **N/A for a sample** | Streaming is a property of the TTS engine, not of a reference recording |
| Latency | **N/A for a sample** | Same as above |
| Commercial-use rights | **Unknown — blocking** | Origin, generating service and its terms are unknown |
| Licence restrictions | **Unknown — blocking** | Same as above |

## 6. Decision

**The sample is not approved for use in the product at this time.** Blocking items:

1. Owner must state the origin of the file (which tool/service produced it, or who the speaker is) and provide the applicable terms or speaker consent.
2. Even with rights cleared, it does not solve Serbian speech. A Serbian-capable voice is required for the MVP.

## 7. Recommended path to a Serbian voice (no spending)

| Step | Action | Cost |
|---|---|---|
| 1 | Allow `huggingface.co` in the development environment (or run tests on the owner's machine) so candidate models can be downloaded | Free |
| 2 | Read the model card of the Piper `sr_RS` voice(s): confirm language (Serbian vs. Sorbian), dataset, licence | Free |
| 3 | Inventory other open Serbian TTS models/datasets and verify each licence (code licence **and** weight licence **and** dataset licence separately) | Free |
| 4 | Build a Serbian pronunciation test set (≈ 100 sentences: numbers, prices in RSD, dates, addresses, Latin & Cyrillic input, brand names, English loanwords) | Free |
| 5 | Run blind listening tests (owner + ≥ 2 native speakers) scoring naturalness and pronunciation (MOS 1–5) | Free |
| 6 | Measure CPU latency (time-to-first-audio) for each candidate on the target hardware | Free |
| 7 | If no free candidate reaches the bar (proposed: MOS ≥ 3.5, time-to-first-audio ≤ 500 ms), prepare a costed comparison of paid Serbian TTS services for owner approval | Free to prepare; using them requires approval |
| 8 | Optional: commission an original, consented Serbian voice recording (voice actor + written licence) to train a custom voice | Paid — requires approval |

## 8. Open questions for the owner

1. Where does `naracija_test.mp3` come from (tool/service or human speaker)? Do you have its terms of use or the speaker's written permission?
2. Is the goal to reuse *this particular voice timbre* in Serbian, or simply to have *a high-quality, natural voice* in Serbian? (The second is much more achievable without legal risk.)
3. Do you want a male or female default voice, and should the owner be able to choose among several voices?
