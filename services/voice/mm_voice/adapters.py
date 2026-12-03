"""Modular speech adapters. Only local, free engines; nothing is sent over the network."""
from __future__ import annotations

import asyncio
import io
import os
import shlex
import shutil
import tempfile
import wave

import numpy as np

from .audio import float_to_int16, resample


def read_wav(data: bytes) -> tuple[np.ndarray, int]:
    with wave.open(io.BytesIO(data)) as w:
        rate, ch, width = w.getframerate(), w.getnchannels(), w.getsampwidth()
        raw = w.readframes(w.getnframes())
    if width != 2:
        raise ValueError("Podržan je samo 16-bitni PCM WAV.")
    x = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    if ch > 1:
        x = x.reshape(-1, ch).mean(axis=1)
    return x, rate


def write_wav(x: np.ndarray, rate: int) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(rate)
        w.writeframes(float_to_int16(x).tobytes())
    return buf.getvalue()


async def _run(cmd: list[str], stdin: bytes | None, timeout: float) -> bytes:
    p = await asyncio.create_subprocess_exec(*cmd, stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL)
    out, _ = await asyncio.wait_for(p.communicate(stdin), timeout)
    if p.returncode != 0:
        raise RuntimeError(f"{os.path.basename(cmd[0])} exit {p.returncode}")
    return out


class EspeakTts:
    """eSpeak NG (GPL-3.0) run as a separate process. Serbian voice 'sr' — formant synthesis, robotic but free and offline."""

    def __init__(self) -> None:
        self.bin = shutil.which("espeak-ng")
        self.voice = os.environ.get("MM_VOICE_ESPEAK_VOICE", "sr")
        self.rate = int(os.environ.get("MM_VOICE_ESPEAK_SPEED", "160"))

    @property
    def available(self) -> bool:
        return bool(self.bin)

    @property
    def label(self) -> str:
        return f"eSpeak NG, glas „{self.voice}” (robotski kvalitet, lokalno)"

    reason = "espeak-ng nije instaliran (apt-get install espeak-ng)."

    async def synth(self, text: str, out_rate: int = 48000) -> np.ndarray:
        # Text goes via stdin (no shell, no argument injection).
        data = await _run([self.bin, "-v", self.voice, "-s", str(self.rate), "--stdout"], text.encode("utf-8"), 20)
        x, rate = read_wav(data)
        return resample(x, rate, out_rate)


class CommandTts:
    """Any local TTS command that reads UTF-8 text on stdin and writes a WAV to stdout (e.g. Piper with a locally installed voice).
    Configure with MM_VOICE_TTS_CMD. Not configured in this environment."""

    def __init__(self, cmd: str) -> None:
        self.cmd = shlex.split(cmd)
        self.available = bool(self.cmd) and shutil.which(self.cmd[0]) is not None
        self.label = f"Lokalna TTS komanda: {os.path.basename(self.cmd[0])}" if self.cmd else "—"
        self.reason = "Komanda nije pronađena."

    async def synth(self, text: str, out_rate: int = 48000) -> np.ndarray:
        x, rate = read_wav(await _run(self.cmd, text.encode("utf-8"), 60))
        return resample(x, rate, out_rate)


class NoStt:
    available = False
    label = "—"
    reason = ("Nijedan lokalni STT model nije instaliran. Preuzimanje modela nije izvršeno (Hugging Face je zabranjen, a besplatan srpski STT model "
              "sa proverenom licencom nije dostupan offline u ovom okruženju). Koristite otkucani unos.")

    async def transcribe(self, audio16k: np.ndarray) -> str:  # pragma: no cover
        raise RuntimeError("STT nije aktivan")


class CommandStt:
    """Any local STT command: called with a 16 kHz mono WAV path as the last argument, prints the transcript on stdout
    (e.g. whisper.cpp with a locally present model). Configure with MM_VOICE_STT_CMD."""

    def __init__(self, cmd: str) -> None:
        self.cmd = shlex.split(cmd)
        self.available = bool(self.cmd) and shutil.which(self.cmd[0]) is not None
        self.label = f"Lokalna STT komanda: {os.path.basename(self.cmd[0])}" if self.cmd else "—"
        self.reason = "Komanda nije pronađena."

    async def transcribe(self, audio16k: np.ndarray) -> str:
        with tempfile.NamedTemporaryFile(suffix=".wav", delete=True) as f:
            f.write(write_wav(audio16k, 16000)); f.flush()
            out = await _run(self.cmd + [f.name], None, 60)
        return out.decode("utf-8", "replace").strip()[:1000]


def make_tts():
    cmd = os.environ.get("MM_VOICE_TTS_CMD")
    return CommandTts(cmd) if cmd else EspeakTts()


def make_stt():
    cmd = os.environ.get("MM_VOICE_STT_CMD")
    return CommandStt(cmd) if cmd else NoStt()
