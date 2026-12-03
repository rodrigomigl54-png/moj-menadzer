"""WebRTC voice server. Listens on 127.0.0.1 only; every HTTP call requires the shared x-mm-voice-token.

Pipeline per session: browser mic → (aiortc) → 16 kHz mono → VAD → turn detection → STT adapter (if active) → API /api/internal/voice/turn
→ reply text → TTS adapter → outgoing audio track. Typed text from the data channel replaces STT when it is not active.
Barge-in: user speech while the assistant is speaking stops playback immediately. Silence: re-prompt once, then hang up.
"""
from __future__ import annotations

import asyncio
import fractions
import hmac
import json
import logging
import os
import time
from pathlib import Path

import aiohttp
import numpy as np
from aiohttp import web
from aiortc import MediaStreamTrack, RTCPeerConnection, RTCSessionDescription, RTCConfiguration
from av import AudioFrame

from .adapters import make_stt, make_tts
from .audio import VAD_RATE, Chunker, TurnDetector, float_to_int16, make_vad, resample, to_mono_float

log = logging.getLogger("mm_voice")
OUT_RATE = 48000
FRAME = 960  # 20 ms


def load_env() -> None:
    root = Path(__file__).resolve().parents[3]
    f = root / ".env"
    if f.is_file():
        for line in f.read_text().splitlines():
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip())


load_env()
TOKEN = os.environ.get("MM_VOICE_TOKEN", "")
API = f"http://127.0.0.1:{os.environ.get('MM_API_PORT', '4000')}"
REPROMPT_S = float(os.environ.get("MM_VOICE_REPROMPT_S", "15"))
HANGUP_S = float(os.environ.get("MM_VOICE_HANGUP_S", "45"))
GREETING = "Dobar dan. Ovde glasovni asistent. Kako mogu da pomognem?"
REPROMPT = "Da li ste još tu? Možete postaviti pitanje."
GOODBYE = "Pošto vas ne čujem, završavam razgovor. Prijatno."
NO_STT = "Čuo sam da govorite, ali prepoznavanje govora trenutno nije aktivno. Molim vas, otkucajte pitanje."

VAD_INFO = make_vad()  # probe once for /health
STT = make_stt()
TTS = make_tts()
SESSIONS: dict[str, "VoiceSession"] = {}


class OutTrack(MediaStreamTrack):
    """Outgoing 48 kHz mono audio: plays queued TTS samples, silence otherwise. Real-time paced."""
    kind = "audio"

    def __init__(self) -> None:
        super().__init__()
        self.buf = np.zeros(0, dtype=np.int16)
        self.pts = 0
        self.t0: float | None = None
        self.on_drained = None

    def play(self, x: np.ndarray) -> None:
        self.buf = np.concatenate([self.buf, float_to_int16(x)])

    def clear(self) -> None:
        self.buf = np.zeros(0, dtype=np.int16)

    @property
    def playing(self) -> bool:
        return len(self.buf) > 0

    async def recv(self) -> AudioFrame:
        if self.t0 is None:
            self.t0 = time.monotonic()
        wait = self.t0 + self.pts / OUT_RATE - time.monotonic()
        if wait > 0:
            await asyncio.sleep(wait)
        if len(self.buf):
            chunk, self.buf = self.buf[:FRAME], self.buf[FRAME:]
            if len(chunk) < FRAME:
                chunk = np.concatenate([chunk, np.zeros(FRAME - len(chunk), dtype=np.int16)])
            if not len(self.buf) and self.on_drained:
                self.on_drained()
        else:
            chunk = np.zeros(FRAME, dtype=np.int16)
        frame = AudioFrame.from_ndarray(chunk.reshape(1, -1), format="s16", layout="mono")
        frame.sample_rate, frame.pts, frame.time_base = OUT_RATE, self.pts, fractions.Fraction(1, OUT_RATE)
        self.pts += FRAME
        return frame


class VoiceSession:
    def __init__(self, sid: str, surface: str) -> None:
        self.sid, self.surface = sid, surface
        self.pc = RTCPeerConnection(RTCConfiguration(iceServers=[]))
        self.out = OutTrack()
        self.out.on_drained = self._drained
        self.dc = None
        self.pending: list[str] = []
        self.vad, _ = make_vad()
        self.turns = TurnDetector()
        self.chunker = Chunker()
        self.muted = False
        self.state = "povezivanje"
        self.last_activity = time.monotonic()
        self.reprompted = False
        self.closed = False
        self.busy = False
        self.last_no_stt = 0.0
        self.stats = {"speech_segments": 0, "barge_ins": 0, "turns": 0, "reprompts": 0}
        self.tasks: list[asyncio.Task] = []

    # ── events to the browser ──
    def emit(self, **ev) -> None:
        msg = json.dumps(ev, ensure_ascii=False)
        if self.dc is not None and self.dc.readyState == "open":
            self.dc.send(msg)
        else:
            self.pending.append(msg)

    def set_state(self, s: str) -> None:
        if s != self.state:
            self.state = s
            self.emit(state=s)

    def _drained(self) -> None:
        self.last_activity = time.monotonic()
        if self.state == "govorim":
            self.set_state("slušam")

    async def say(self, text: str, role: str = "ai") -> None:
        self.emit(role=role, text=text)
        if not TTS.available:
            self.set_state("slušam")
            return
        try:
            audio = await TTS.synth(text, OUT_RATE)
        except Exception as e:  # TTS failure must not kill the call
            log.warning("tts failed: %s", e)
            self.emit(role="system", text="Sinteza govora nije uspela; odgovor je prikazan kao tekst.")
            self.set_state("slušam")
            return
        if self.closed:
            return
        self.out.clear()
        self.set_state("govorim")
        self.out.play(audio)

    async def user_turn(self, text: str, source: str) -> None:
        text = text.strip()[:1000]
        if not text or self.busy:
            return
        self.busy = True
        self.last_activity, self.reprompted = time.monotonic(), False
        self.out.clear()
        self.emit(role="user", text=text)
        self.set_state("razmišljam")
        try:
            async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=20)) as s:
                async with s.post(f"{API}/api/internal/voice/turn", json={"sessionId": self.sid, "text": text, "source": source},
                                  headers={"x-mm-voice-token": TOKEN}) as r:
                    data = await r.json()
                    reply = data.get("reply") if r.status == 200 else data.get("message", "Greška servera.")
        except Exception as e:
            log.warning("turn failed: %s", e)
            reply = "Izvinite, trenutno ne mogu da dobijem odgovor. Pokušajte ponovo."
        self.stats["turns"] += 1
        self.busy = False
        await self.say(reply)

    # ── incoming audio ──
    async def consume(self, track) -> None:
        while not self.closed:
            try:
                frame = await track.recv()
            except Exception:
                return
            if self.muted:
                continue
            x = to_mono_float(frame.to_ndarray(), len(frame.layout.channels))
            x = resample(x, frame.sample_rate, VAD_RATE)
            for chunk in self.chunker.push(x):
                p = self.vad.prob(chunk)
                ev = self.turns.feed(p, chunk)
                if ev == "start":
                    self.last_activity, self.reprompted = time.monotonic(), False
                    self.emit(vad="speech_start")
                    if self.out.playing:  # barge-in
                        self.out.clear()
                        self.stats["barge_ins"] += 1
                        self.emit(event="barge_in")
                    self.set_state("slušam")
                elif ev in ("end", "too_short"):
                    audio = self.turns.take_audio()
                    self.emit(vad="speech_end")
                    self.last_activity = time.monotonic()
                    if ev == "end":
                        self.stats["speech_segments"] += 1
                        self.tasks.append(asyncio.ensure_future(self.on_speech(audio)))

    async def on_speech(self, audio16k: np.ndarray) -> None:
        if STT.available:
            try:
                text = await STT.transcribe(audio16k)
            except Exception as e:
                log.warning("stt failed: %s", e)
                text = ""
            if text:
                await self.user_turn(text, "stt")
            return
        if time.monotonic() - self.last_no_stt > 10:
            self.last_no_stt = time.monotonic()
            await self.say(NO_STT, role="system")

    async def watchdog(self) -> None:
        while not self.closed:
            await asyncio.sleep(0.5)
            if self.busy or self.out.playing or self.turns.speaking:
                continue
            idle = time.monotonic() - self.last_activity
            if idle > HANGUP_S:
                await self.say(GOODBYE)
                await asyncio.sleep(min(6.0, 0.5 + len(self.out.buf) / OUT_RATE))
                await self.close("ended")
                return
            if idle > REPROMPT_S and not self.reprompted:
                self.reprompted = True
                self.stats["reprompts"] += 1
                await self.say(REPROMPT)

    async def close(self, status: str = "ended") -> None:
        if self.closed:
            return
        self.closed = True
        self.emit(state="završeno", stats=self.stats)
        SESSIONS.pop(self.sid, None)
        me = asyncio.current_task()
        for t in self.tasks:
            if t is not me:
                t.cancel()
        try:
            async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=5)) as s:
                await s.post(f"{API}/api/internal/voice/end", json={"sessionId": self.sid, "status": status}, headers={"x-mm-voice-token": TOKEN})
        except Exception:
            pass
        await self.pc.close()


def authorized(request: web.Request) -> bool:
    t = request.headers.get("x-mm-voice-token", "")
    return bool(TOKEN) and hmac.compare_digest(t.encode(), TOKEN.encode())


async def health(request: web.Request) -> web.Response:
    if not authorized(request):
        return web.json_response({"error": "unauthorized"}, status=401)
    vad, vad_note = VAD_INFO
    return web.json_response({
        "ok": True, "sessions": len(SESSIONS), "transport": "WebRTC (aiortc), samo lokalno — nije PSTN",
        "vad": {"available": True, "label": vad.label, "note": vad_note},
        "stt": {"available": STT.available, "label": STT.label, "reason": None if STT.available else STT.reason},
        "tts": {"available": TTS.available, "label": TTS.label, "reason": None if TTS.available else TTS.reason},
        "features": {"bargeIn": True, "silenceReprompt": REPROMPT_S, "silenceHangup": HANGUP_S, "typedFallback": True},
    })


async def offer(request: web.Request) -> web.Response:
    if not authorized(request):
        return web.json_response({"error": "unauthorized"}, status=401)
    if len(SESSIONS) >= int(os.environ.get("MM_VOICE_MAX_SESSIONS", "4")):
        return web.json_response({"error": "busy", "message": "Previše istovremenih razgovora."}, status=503)
    body = await request.json()
    sid, surface, sdp = str(body.get("sessionId", "")), str(body.get("surface", "app")), str(body.get("sdp", ""))
    if not sid or len(sdp) > 20000 or body.get("type") != "offer":
        return web.json_response({"error": "bad_request"}, status=400)
    s = VoiceSession(sid, surface)
    SESSIONS[sid] = s
    pc = s.pc

    @pc.on("datachannel")
    def on_dc(ch):
        s.dc = ch
        @ch.on("open")
        def _open():
            for m in s.pending:
                ch.send(m)
            s.pending.clear()
        if ch.readyState == "open":
            _open()

        @ch.on("message")
        def on_msg(m):
            try:
                ev = json.loads(m)
            except Exception:
                return
            if ev.get("type") == "text" and isinstance(ev.get("text"), str):
                s.tasks.append(asyncio.ensure_future(s.user_turn(ev["text"], "typed")))
            elif ev.get("type") == "simulated_stt" and isinstance(ev.get("text"), str) and os.environ.get("MM_VOICE_ALLOW_SIMULATED_STT") == "1":
                s.tasks.append(asyncio.ensure_future(s.user_turn(ev["text"], "simulated_stt")))
            elif ev.get("type") == "mic":
                s.muted = bool(ev.get("muted"))
                s.emit(mic="isključen" if s.muted else "uključen")
            elif ev.get("type") == "hangup":
                asyncio.ensure_future(s.close("ended"))

    @pc.on("track")
    def on_track(track):
        if track.kind == "audio":
            s.tasks.append(asyncio.ensure_future(s.consume(track)))

    @pc.on("connectionstatechange")
    async def on_state():
        if pc.connectionState == "connected":
            s.set_state("slušam")
            s.tasks.append(asyncio.ensure_future(s.watchdog()))
            await asyncio.sleep(0.3)
            await s.say(GREETING)
        elif pc.connectionState in ("failed", "closed", "disconnected"):
            await s.close("failed" if pc.connectionState == "failed" else "ended")

    pc.addTrack(s.out)
    await pc.setRemoteDescription(RTCSessionDescription(sdp=sdp, type="offer"))
    await pc.setLocalDescription(await pc.createAnswer())
    return web.json_response({"sdp": pc.localDescription.sdp, "type": pc.localDescription.type})


async def on_shutdown(app: web.Application) -> None:
    await asyncio.gather(*(s.close("ended") for s in list(SESSIONS.values())), return_exceptions=True)


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s voice %(levelname)s %(message)s")
    if not TOKEN:
        raise SystemExit("MM_VOICE_TOKEN nije postavljen (pokrenite scripts/setup.sh).")
    app = web.Application(client_max_size=64 * 1024)
    app.router.add_get("/health", health)
    app.router.add_post("/offer", offer)
    app.on_shutdown.append(on_shutdown)
    port = int(os.environ.get("MM_VOICE_PORT", "4300"))
    vad, note = VAD_INFO
    log.info("listening on 127.0.0.1:%s | VAD: %s | STT: %s | TTS: %s", port, vad.label, STT.label if STT.available else "nije aktivan", TTS.label if TTS.available else "nije aktivan")
    web.run_app(app, host="127.0.0.1", port=port, print=None)


if __name__ == "__main__":
    main()
