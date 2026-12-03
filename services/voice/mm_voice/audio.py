"""Pure audio helpers: format conversion, VAD backends and turn detection. No network, no I/O → unit-testable."""
from __future__ import annotations

import glob
import os
from dataclasses import dataclass, field

import numpy as np

VAD_RATE = 16000
VAD_CHUNK = 512  # 32 ms at 16 kHz (Silero requirement)


def to_mono_float(samples: np.ndarray, channels: int) -> np.ndarray:
    """int16 interleaved → mono float32 in [-1, 1]."""
    x = samples.astype(np.float32).reshape(-1) / 32768.0
    if channels > 1:
        x = x[: len(x) - len(x) % channels].reshape(-1, channels).mean(axis=1)
    return x


def resample(x: np.ndarray, src: int, dst: int) -> np.ndarray:
    """Linear-interpolation resampler (adequate for VAD input and speech playback)."""
    if src == dst or len(x) == 0:
        return x.astype(np.float32)
    n = int(round(len(x) * dst / src))
    t_src = np.arange(len(x), dtype=np.float64) / src
    t_dst = np.arange(n, dtype=np.float64) / dst
    return np.interp(t_dst, t_src, x).astype(np.float32)


def float_to_int16(x: np.ndarray) -> np.ndarray:
    return (np.clip(x, -1.0, 1.0) * 32767.0).astype(np.int16)


def rms_dbfs(x: np.ndarray) -> float:
    if len(x) == 0:
        return -120.0
    r = float(np.sqrt(np.mean(np.square(x, dtype=np.float64))))
    return 20.0 * np.log10(max(r, 1e-6))


class EnergyVad:
    """Fallback VAD (no model): energy threshold. Less robust to noise than Silero."""
    label = "Energetski prag (rezervni VAD, bez modela)"

    def __init__(self, threshold_dbfs: float = -38.0):
        self.threshold = threshold_dbfs

    def reset(self) -> None:
        pass

    def prob(self, chunk: np.ndarray) -> float:
        return 0.9 if rms_dbfs(chunk) > self.threshold else 0.05


class SileroVad:
    """Silero VAD (MIT) via onnxruntime — model file comes from the silero-vad PyPI wheel, loaded locally."""
    label = "Silero VAD (ONNX, MIT licenca, lokalno)"

    def __init__(self, model_path: str):
        import onnxruntime as ort  # local import so the energy fallback works without it
        opts = ort.SessionOptions()
        opts.inter_op_num_threads = 1
        opts.intra_op_num_threads = 1
        self.sess = ort.InferenceSession(model_path, sess_options=opts, providers=["CPUExecutionProvider"])
        self.reset()

    def reset(self) -> None:
        self.state = np.zeros((2, 1, 128), dtype=np.float32)
        self.context = np.zeros((1, 64), dtype=np.float32)

    def prob(self, chunk: np.ndarray) -> float:
        x = np.concatenate([self.context, chunk.reshape(1, -1).astype(np.float32)], axis=1)
        out, self.state = self.sess.run(None, {"input": x, "state": self.state, "sr": np.array(VAD_RATE, dtype=np.int64)})
        self.context = x[:, -64:]
        return float(out[0][0])


def find_silero_model() -> str | None:
    env = os.environ.get("MM_VOICE_VAD_MODEL")
    if env and os.path.isfile(env):
        return env
    here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    for p in glob.glob(os.path.join(here, ".venv", "lib", "python*", "site-packages", "silero_vad", "data", "silero_vad.onnx")):
        return p
    return None


def make_vad():
    path = find_silero_model()
    if path:
        try:
            return SileroVad(path), None
        except Exception as e:  # pragma: no cover - depends on local install
            return EnergyVad(), f"Silero nije učitan ({e}); koristi se energetski prag."
    return EnergyVad(), "Silero model nije instaliran; koristi se energetski prag."


@dataclass
class TurnDetector:
    """Endpointing state machine over VAD probabilities (one value per 32 ms chunk).

    speech starts after `start_ms` of probability ≥ on_threshold; ends after `end_ms` below off_threshold.
    """
    on_threshold: float = 0.5
    off_threshold: float = 0.35
    start_ms: int = 96
    end_ms: int = 640
    min_speech_ms: int = 200
    max_speech_ms: int = 15000
    chunk_ms: float = VAD_CHUNK * 1000 / VAD_RATE
    speaking: bool = False
    _above: float = 0.0
    _below: float = 0.0
    _dur: float = 0.0
    buffer: list = field(default_factory=list)

    def feed(self, p: float, chunk: np.ndarray | None = None) -> str | None:
        """Returns 'start', 'end', 'too_short' or None."""
        if not self.speaking:
            self._above = self._above + self.chunk_ms if p >= self.on_threshold else 0.0
            if chunk is not None:
                self.buffer = (self.buffer + [chunk])[-8:]  # keep ~250 ms pre-roll
            if self._above >= self.start_ms:
                self.speaking, self._below, self._dur = True, 0.0, self._above
                return "start"
            return None
        if chunk is not None:
            self.buffer.append(chunk)
        self._dur += self.chunk_ms
        self._below = self._below + self.chunk_ms if p < self.off_threshold else 0.0
        if self._below >= self.end_ms or self._dur >= self.max_speech_ms:
            self.speaking, self._above = False, 0.0
            dur = self._dur - self._below
            return "end" if dur >= self.min_speech_ms else "too_short"
        return None

    def take_audio(self) -> np.ndarray:
        a = np.concatenate(self.buffer) if self.buffer else np.zeros(0, dtype=np.float32)
        self.buffer = []
        return a


class Chunker:
    """Accumulates arbitrary-length 16 kHz float audio and yields fixed VAD_CHUNK blocks."""

    def __init__(self) -> None:
        self.rest = np.zeros(0, dtype=np.float32)

    def push(self, x: np.ndarray):
        self.rest = np.concatenate([self.rest, x.astype(np.float32)])
        while len(self.rest) >= VAD_CHUNK:
            yield self.rest[:VAD_CHUNK]
            self.rest = self.rest[VAD_CHUNK:]
