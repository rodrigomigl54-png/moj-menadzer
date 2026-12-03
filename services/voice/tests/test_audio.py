"""Unit tests for the voice pipeline. Uses only synthetic signals and locally synthesized speech (espeak-ng) — never the owner's voice sample."""
import asyncio
import shutil
import unittest

import numpy as np

from mm_voice.adapters import EspeakTts, NoStt, read_wav, write_wav
from mm_voice.audio import VAD_CHUNK, VAD_RATE, Chunker, EnergyVad, TurnDetector, find_silero_model, make_vad, resample, rms_dbfs, to_mono_float


def tone(sec, rate=VAD_RATE, f=440.0, amp=0.3):
    t = np.arange(int(sec * rate)) / rate
    return (amp * np.sin(2 * np.pi * f * t)).astype(np.float32)


def probs(vad, x):
    vad.reset()
    return [vad.prob(c) for c in Chunker().push(x)]


class FormatTests(unittest.TestCase):
    def test_mono_downmix_and_scale(self):
        st = np.array([[1000, 3000, -32768, -32768]], dtype=np.int16)
        m = to_mono_float(st, 2)
        self.assertEqual(len(m), 2)
        self.assertAlmostEqual(m[0], 2000 / 32768, places=5)
        self.assertAlmostEqual(m[1], -1.0, places=5)

    def test_resample_length_and_frequency(self):
        x = tone(1.0, 48000, 300)
        y = resample(x, 48000, 16000)
        self.assertEqual(len(y), 16000)
        spec = np.abs(np.fft.rfft(y))
        self.assertAlmostEqual(np.argmax(spec) * 16000 / len(y), 300, delta=2)

    def test_wav_roundtrip(self):
        x = tone(0.2)
        y, rate = read_wav(write_wav(x, VAD_RATE))
        self.assertEqual(rate, VAD_RATE)
        self.assertLess(float(np.max(np.abs(x - y))), 1e-3)

    def test_chunker_fixed_blocks(self):
        c = Chunker()
        out = list(c.push(np.zeros(1000))) + list(c.push(np.zeros(100)))
        self.assertEqual([len(b) for b in out], [VAD_CHUNK, VAD_CHUNK])
        self.assertEqual(len(c.rest), 1100 - 2 * VAD_CHUNK)

    def test_rms(self):
        self.assertLess(rms_dbfs(np.zeros(100)), -100)
        self.assertAlmostEqual(rms_dbfs(np.ones(100, dtype=np.float32)), 0.0, places=3)


class TurnDetectorTests(unittest.TestCase):
    def run_seq(self, seq):
        td, events = TurnDetector(), []
        for p in seq:
            e = td.feed(p)
            if e:
                events.append(e)
        return events

    def test_start_and_end(self):
        self.assertEqual(self.run_seq([0.0] * 5 + [0.9] * 30 + [0.0] * 30), ["start", "end"])

    def test_brief_blip_ignored(self):
        self.assertEqual(self.run_seq([0.9, 0.9, 0.0] * 10), [])

    def test_hysteresis_keeps_turn_through_short_pause(self):
        # 10 chunks (~320 ms) of pause < end_ms (640 ms) → still one turn
        self.assertEqual(self.run_seq([0.9] * 20 + [0.1] * 10 + [0.9] * 20 + [0.0] * 30), ["start", "end"])

    def test_max_length_forces_end(self):
        ev = self.run_seq([0.9] * 600)
        self.assertEqual(ev[:2], ["start", "end"])

    def test_pre_roll_audio_kept(self):
        td = TurnDetector()
        for _ in range(3):
            td.feed(0.9, np.ones(VAD_CHUNK, dtype=np.float32))
        self.assertTrue(td.speaking)
        self.assertGreaterEqual(len(td.take_audio()), 3 * VAD_CHUNK)


class VadTests(unittest.TestCase):
    def test_energy_vad(self):
        v = EnergyVad()
        self.assertLess(max(probs(v, np.zeros(VAD_RATE, dtype=np.float32))), 0.5)
        self.assertGreater(min(probs(v, tone(0.5))), 0.5)

    @unittest.skipUnless(find_silero_model(), "Silero model nije instaliran")
    def test_silero_silence_and_noise_rejected(self):
        v, note = make_vad()
        self.assertIsNone(note)
        rng = np.random.default_rng(1)
        self.assertLess(max(probs(v, np.zeros(VAD_RATE, dtype=np.float32))), 0.3)
        self.assertLess(np.mean(probs(v, (rng.normal(0, 0.01, VAD_RATE)).astype(np.float32))), 0.3)

    @unittest.skipUnless(find_silero_model() and shutil.which("espeak-ng"), "Silero ili espeak-ng nedostaje")
    def test_silero_detects_synthetic_serbian_speech(self):
        v, _ = make_vad()
        speech = asyncio.run(EspeakTts().synth("Dobar dan, zanima me koliko košta šišanje i da li radite subotom.", VAD_RATE))
        x = np.concatenate([np.zeros(VAD_RATE // 2, dtype=np.float32), speech, np.zeros(VAD_RATE, dtype=np.float32)])
        td, events = TurnDetector(), []
        v.reset()
        for c in Chunker().push(x):
            e = td.feed(v.prob(c), c)
            if e:
                events.append(e)
        self.assertIn("start", events)
        self.assertEqual(events[-1], "end")


class AdapterTests(unittest.TestCase):
    @unittest.skipUnless(shutil.which("espeak-ng"), "espeak-ng nije instaliran")
    def test_espeak_serbian_synthesis(self):
        t = EspeakTts()
        self.assertTrue(t.available)
        x = asyncio.run(t.synth("Zdravo, ovo je test.", 48000))
        self.assertGreater(len(x), 48000 * 0.5)
        self.assertGreater(rms_dbfs(x), -40)

    def test_espeak_text_is_not_a_shell_argument(self):
        # Text is passed on stdin; flags-looking text must be spoken, not interpreted.
        if not shutil.which("espeak-ng"):
            self.skipTest("espeak-ng nije instaliran")
        x = asyncio.run(EspeakTts().synth("--help; rm -rf /", 16000))
        self.assertGreater(len(x), 1000)

    def test_stt_reports_not_active(self):
        s = NoStt()
        self.assertFalse(s.available)
        self.assertIn("Hugging Face", s.reason)


if __name__ == "__main__":
    unittest.main()
