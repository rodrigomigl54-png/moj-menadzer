"""End-to-end voice self-test: a headless WebRTC client (aiortc) talks to the API + local voice service exactly like a browser.
Audio sent as the "caller" is synthesized locally by espeak-ng (synthetic) — the owner's voice sample is never used.
Usage: bash scripts/voice-test.sh   (API on :4000 with seeded demo data must be running)
"""
import asyncio
import json
import os
import sys
import time

import aiohttp
import numpy as np
from aiortc import RTCConfiguration, RTCPeerConnection, RTCSessionDescription

from mm_voice.adapters import EspeakTts
from mm_voice.audio import rms_dbfs, to_mono_float
from mm_voice.server import API, OutTrack

ORIGIN = os.environ.get("MM_WEB_ORIGIN", "http://localhost:5173")
EMAIL, PASSWORD = "demo@mojmenadzer.local", "Demo-lozinka-2026!"  # synthetic local demo account (seed)
results: list[tuple[str, bool, str]] = []


def check(name, ok, detail=""):
    results.append((name, bool(ok), detail))
    print(("PASS " if ok else "FAIL ") + name + (f" — {detail}" if detail else ""), flush=True)


class Client:
    def __init__(self):
        self.events: list[dict] = []
        self.heard_frames = 0
        self.mic = OutTrack()
        self.pc = RTCPeerConnection(RTCConfiguration(iceServers=[]))

    async def wait(self, pred, timeout, start=0):
        t0 = time.monotonic()
        while time.monotonic() - t0 < timeout:
            for e in self.events[start:]:
                if pred(e):
                    return e
            await asyncio.sleep(0.05)
        return None


async def main():
    tts = EspeakTts()
    speech = await tts.synth("Dobar dan, zanima me koliko košta šišanje i da li radite subotom.", 48000)
    jar = aiohttp.CookieJar(unsafe=True)
    hdr = {"x-mm-csrf": "1", "origin": ORIGIN}
    async with aiohttp.ClientSession(cookie_jar=jar, headers=hdr) as http:
        r = await http.post(f"{API}/api/auth/login", json={"email": EMAIL, "password": PASSWORD})
        check("prijava demo vlasnika", r.status == 200, f"HTTP {r.status}")
        biz = (await (await http.get(f"{API}/api/businesses")).json())[0]
        st = await (await http.get(f"{API}/api/voice/status")).json()
        check("glasovni servis radi", st.get("running"), json.dumps({k: st.get(k, {}).get("available") for k in ("vad", "stt", "tts")}))

        c = Client()
        c.pc.addTrack(c.mic)
        dc = c.pc.createDataChannel("events")
        dc.on("message", lambda m: c.events.append(json.loads(m)))

        @c.pc.on("track")
        def on_track(track):
            async def consume():
                while True:
                    try:
                        f = await track.recv()
                    except Exception:
                        return
                    if rms_dbfs(to_mono_float(f.to_ndarray(), len(f.layout.channels))) > -45:
                        c.heard_frames += 1
            asyncio.ensure_future(consume())

        await c.pc.setLocalDescription(await c.pc.createOffer())
        r = await http.post(f"{API}/api/b/{biz['id']}/voice/offer", json={"sdp": c.pc.localDescription.sdp, "type": "offer"})
        ans = await r.json()
        check("SDP razmena preko API-ja", r.status == 200 and "sdp" in ans, f"HTTP {r.status}")
        if r.status != 200:
            return
        await c.pc.setRemoteDescription(RTCSessionDescription(sdp=ans["sdp"], type="answer"))
        sid = ans["sessionId"]

        g = await c.wait(lambda e: e.get("role") == "ai", 10)
        check("pozdrav (tekst)", g, g and g["text"])
        await c.wait(lambda e: e.get("state") == "govorim", 5)
        await asyncio.sleep(1.5)
        check("pozdrav (zvuk stiže preko WebRTC-a)", c.heard_frames > 20, f"{c.heard_frames} ne-tihih okvira od 20 ms")
        await c.wait(lambda e: e.get("state") == "slušam", 15, start=len(c.events) - 1)

        n = len(c.events)
        c.mic.play(speech)
        s1 = await c.wait(lambda e: e.get("vad") == "speech_start", 6, n)
        s2 = await c.wait(lambda e: e.get("vad") == "speech_end", 12, n)
        check("VAD: početak govora", s1)
        check("VAD: kraj govora (endpointing)", s2)
        nostt = await c.wait(lambda e: e.get("role") == "system" and "otkucajte" in e.get("text", ""), 8, n)
        check("STT nije aktivan → jasna poruka korisniku", nostt)
        await c.wait(lambda e: e.get("state") == "slušam", 15, len(c.events) - 1)

        n = len(c.events)
        dc.send(json.dumps({"type": "text", "text": "kako ide posao?"}))
        u = await c.wait(lambda e: e.get("role") == "user", 5, n)
        th = await c.wait(lambda e: e.get("state") == "razmišljam", 5, n)
        a = await c.wait(lambda e: e.get("role") == "ai", 15, n)
        sp = await c.wait(lambda e: e.get("state") == "govorim", 10, n)
        check("otkucan unos → odgovor menadžera", u and th and a, a and a["text"][:90])
        check("stanje: govorim", sp)

        n = len(c.events)
        await asyncio.sleep(0.4)
        c.mic.play(speech)
        b = await c.wait(lambda e: e.get("event") == "barge_in", 6, n)
        check("barge-in: korisnik prekida asistenta", b)
        c.mic.clear()
        await c.wait(lambda e: e.get("vad") == "speech_end", 8, n)
        silence_mark = len(c.events)
        await asyncio.sleep(11)  # let the no-STT notice rate limit pass and playback finish

        n = len(c.events)
        dc.send(json.dumps({"type": "mic", "muted": True}))
        m = await c.wait(lambda e: e.get("mic") == "isključen", 3, n)
        c.mic.play(speech)
        s = await c.wait(lambda e: e.get("vad") == "speech_start", 4, n)
        check("kontrola mikrofona: isključen mikrofon se ne obrađuje", m and not s)
        c.mic.clear()
        dc.send(json.dumps({"type": "mic", "muted": False}))

        n = len(c.events)
        rp = await c.wait(lambda e: e.get("role") == "ai" and "još tu" in e.get("text", ""), 30, silence_mark)
        check("tišina → ponovni upit", rp)
        end = await c.wait(lambda e: e.get("state") == "završeno", 40, n)
        check("duga tišina → kraj razgovora", end, end and json.dumps(end.get("stats")))
        await asyncio.sleep(1)

        sessions = await (await http.get(f"{API}/api/b/{biz['id']}/voice/sessions")).json()
        row = next((x for x in sessions if x["id"] == sid), None)
        check("sesija zabeležena u bazi (status, obrti)", row and row["status"] == "ended" and len(row["turns"]) >= 1, row and f"{row['status']}, obrta {len(row['turns'])}")

        r = await http.post(f"{API}/api/internal/voice/turn", json={"sessionId": sid, "text": "x", "source": "typed"}, headers={"x-mm-voice-token": "pogresan"})
        check("interni endpoint odbija pogrešan token", r.status == 401, f"HTTP {r.status}")
        async with aiohttp.ClientSession() as raw:
            r = await raw.post(f"http://127.0.0.1:{os.environ.get('MM_VOICE_PORT', '4300')}/offer", json={"sdp": "x", "type": "offer", "sessionId": sid})
            check("glasovni servis odbija poziv bez tokena", r.status == 401, f"HTTP {r.status}")
        await c.pc.close()

    failed = [r for r in results if not r[1]]
    print(f"\nUKUPNO: {len(results) - len(failed)} prošlo, {len(failed)} palo")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    asyncio.run(main())
