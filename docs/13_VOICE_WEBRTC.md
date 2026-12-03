# 13 — Voice (WebRTC-first)

| Field | Value |
|---|---|
| Version | 0.1 |
| Date | 2026-12-03 |
| Status | Proposed — transport feasible; **Serbian TTS unresolved** |

## Purpose

Architecture, feasibility and evaluation plan for the owner-app voice agent and the website voice agent (Master Prompt §9–10).

## 1. Feasibility summary

| Part | Feasible free/local? | Evidence |
|---|---|---|
| WebRTC transport (SFU, rooms, tokens) | **Yes** — LiveKit server, self-hosted, Apache-2.0 | Verified |
| Agent framework (turn-taking, interruptions, plugins) | **Yes** — livekit-agents Apache-2.0 (alt: Pipecat BSD-2) | Verified (PyPI) |
| VAD | **Yes** — Silero VAD, MIT | Verified (PyPI) |
| Serbian STT | **Probably** — faster-whisper (MIT) with Whisper large-v3 or a Serbian fine-tune; zero-shot quality reported weak; fine-tunes report much better WER; **CPU latency for large models is a concern** | Secondary; not measured |
| Serbian TTS | **Unknown** — no commercially-licensed, verified-quality free Serbian voice found yet. Piper `sr_RS` voice exists but licence and even language (Serbian vs Sorbian) unverified; Piper engine is GPL-3.0 | Not verified |
| LLM dialogue in Serbian | Depends on model decision D-04 | — |

WebRTC voice is **not** a phone call; PSTN remains a separate, optional future layer (SIP trunk via LiveKit SIP or similar — paid numbers, approval required).

## 2. Pipeline

```
Browser mic ─WebRTC─► LiveKit room ─► voice worker (Python)
                                        │ Silero VAD + turn detection
                                        │ STT (streaming / chunked) → transcript + confidence
                                        │ → API: /voice/turn  (tenant, session, agent config)
                                        │      Orchestrator → Policy → Brain (confirmed facts)
                                        │ ◄── response text (streamed sentence by sentence)
                                        │ Text normalisation (numbers, RSD prices, dates, abbreviations)
                                        │ TTS (streaming by sentence) 
Browser speaker ◄─WebRTC───────────────┘
```

- **Barge-in**: VAD detects user speech during TTS → stop playback, cancel pending TTS, keep partial context.
- **Silence**: re-prompt after 6 s, end politely after 3 prompts.
- **Low STT confidence**: ask to repeat / offer to type.
- **Reconnection**: client auto-reconnect; session context kept 60 s server-side.
- **Fallbacks**: STT failure → text input; TTS failure → captions; LLM failure → safe message + inquiry capture.
- **Captions** always available (accessibility).
- **Privacy**: visitor notice before microphone; audio not stored by default; transcripts stored with retention policy; owner config of what the website agent may do.

## 3. Serbian text normalisation (TTS front-end)

Numbers with case/gender agreement where feasible ("21 dinar", "22 dinara", "25 dinara"), currency (RSD → "dinara"), dates, times ("u 14:30" → "u četrnaest i trideset"), phone numbers digit-grouped, abbreviations (npr., tj., ul.), Latin/Cyrillic input both accepted. Implemented as a tested TypeScript/Python module.

## 4. Evaluation plan & thresholds (proposed)

| Metric | Method | Threshold (proposal) |
|---|---|---|
| STT WER (clean speech) | 200 Serbian utterances, ≥ 6 speakers, business vocabulary | ≤ 12 % |
| STT WER (noise, 10 dB SNR) | Same set mixed with café/street noise | ≤ 25 % |
| STT latency | End of speech → final transcript, target hardware | ≤ 700 ms |
| TTS naturalness | Blind MOS, ≥ 3 native listeners | ≥ 3.5 / 5 |
| TTS pronunciation | Error count on 100-sentence test set | ≤ 3 % words |
| Time-to-first-audio | End of user speech → first TTS audio | ≤ 1.2 s (stretch 0.8 s) |
| Barge-in reaction | User speech → TTS stops | ≤ 300 ms |
| Robustness | Packet loss 5 %, 300 ms RTT, disconnect/reconnect | Session survives, honest error messages |

If a threshold is not met, it is reported as not met (criterion 18) with measured values and options.

## 5. TTS candidate investigation (next steps)

1. Unblock model downloads (allow `huggingface.co`) or run on owner hardware.
2. Verify Piper `sr_RS` model card(s): language, dataset, licence.
3. Survey other open Serbian/BCS (Bosnian-Croatian-Serbian) TTS models and datasets; check **weights licence and dataset licence** separately; Croatian/Bosnian voices may be acceptable for Serbian only after native-speaker testing (accent and vocabulary differences).
4. Exclude non-commercial models (e.g. CC-BY-NC, Coqui CPML) for production.
5. If none pass, prepare costed comparison of paid Serbian TTS (cloud providers with `sr-RS` voices) — approval required.
6. Custom voice option: consented recording by a voice actor + training (cost: actor fee + compute) — approval required.

## 6. Voice sample

`naracija_test.mp3` evaluated in [`research/VOICE_SAMPLE_EVALUATION.md`](research/VOICE_SAMPLE_EVALUATION.md): technically clean, likely synthetic, English-only, rights unknown → **not approved**.

## 7. Hardware note

Real-time Whisper large-v3 on 4 CPU cores without GPU is expected to be too slow for conversational latency; options: smaller model (quality drop), quantised int8 CTranslate2, Serbian-tuned medium model, GPU hardware (cost), or paid STT. To be measured, not assumed.

## Risks

| Risk | Impact | Mitigation |
|---|---|---|
| No free Serbian TTS of acceptable quality | Criteria 16–18 | Early spike; paid fallback proposal |
| CPU latency too high | Unnatural conversation | Measure; quantisation; streaming partials; hardware decision |
| GPL-3.0 Piper | Licence obligations if linked/distributed | Run as separate service; no modification distribution; or choose another engine |
| Voice impersonation | Legal/ethical | No cloning of real persons without written consent |

## Acceptance criteria

- Evaluation report with measured values for all metrics above; automated audio-loop tests (synthetic audio in → expected transcript/intent) in CI.

## Open questions

- D-05 TTS choice (after evaluation); Q-02 voice sample origin; Q-03 owner hardware/GPU; Q-12 live human takeover.
