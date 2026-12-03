import { useEffect, useRef, useState } from 'react';
import { api, dt } from '../api';
import { useBiz } from '../ctx';
import { useApi, useAction, Loading, Section, Pill } from '../ui';

export function Models() {
  const { base } = useBiz(); const m = useApi<any>(`${base}/models`); const { run } = useAction();
  if (!m.data) return <Loading />;
  const set = (task: string, v: string) => run(() => api(`${base}/models/${task}`, { method: 'PUT', body: v ? { provider: v.split('|')[0], model: v.split('|')[1] } : null }), m.reload);
  return <Section title="AI modeli i glas" sub={m.data.notice}>
    <div className="card tw"><h2>Modeli po zadatku</h2><table><thead><tr><th>Zadatak</th><th>Izbor</th><th>Trenutno koristi</th></tr></thead><tbody>{Object.entries(m.data.tasks).map(([k, label]) => {
      const s = m.data.settings.find((x: any) => x.task_type === k); const r = m.data.routes[k];
      return <tr key={k}><td>{label as string}</td><td><select aria-label={`Model za: ${label}`} value={s ? `${s.provider}|${s.model}` : ''} onChange={(e) => set(k, e.target.value)}><option value="">Automatski (preporuka)</option>
        {m.data.models.filter((x: any) => x.tasks.includes(k)).map((x: any) => <option key={x.provider + x.model} value={`${x.provider}|${x.model}`}>{x.label}{x.available ? '' : ' — NIJE AKTIVAN'}</option>)}</select></td>
        <td>{r.available ? r.label : <Pill s="disabled">nije aktivno</Pill>} <span className="small muted">({r.routedBy === 'manual' ? 'ručno' : r.routedBy === 'fallback' ? 'rezerva' : 'automatski'})</span>{r.warning && <div className="small" style={{ color: 'var(--warn)' }}>{r.warning}</div>}</td></tr>; })}</tbody></table></div>
    <div className="card tw"><h2>Registar modela</h2><table><thead><tr><th>Model</th><th>Lokalno</th><th>Cena</th><th>Licenca</th><th>Status</th></tr></thead><tbody>{m.data.models.map((x: any) =>
      <tr key={x.provider + x.model}><td>{x.label}</td><td>{x.local ? 'da' : 'ne'}</td><td>{x.cost}</td><td className="small">{x.licence}</td><td>{x.available ? <Pill s="active">aktivan</Pill> : <><Pill s="disabled">nije aktivan</Pill> <span className="small muted">{x.reason}</span></>}</td></tr>)}</tbody></table>
      <p className="small muted">Dozvoljeni su samo lokalni, besplatni modeli. Ollama se prihvata isključivo na adresi ovog računara (127.0.0.1). Hugging Face se ne koristi.</p></div>
    <VoicePanel />
  </Section>;
}

type Line = { role: string; text: string };
/** In-app WebRTC voice (browser ↔ local voice service). Typed fallback goes over the same data channel. */
function VoicePanel() {
  const { base } = useBiz(); const st = useApi<any>('/api/voice/status'); const sessions = useApi<any[]>(`${base}/voice/sessions`);
  const [state, setState] = useState('neaktivno'); const [lines, setLines] = useState<Line[]>([]); const [muted, setMuted] = useState(false); const [err, setErr] = useState('');
  const pc = useRef<RTCPeerConnection | null>(null); const dc = useRef<RTCDataChannel | null>(null); const stream = useRef<MediaStream | null>(null); const audio = useRef<HTMLAudioElement>(null);
  const [text, setText] = useState('');
  const stop = () => { pc.current?.close(); pc.current = null; dc.current = null; stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; setState('neaktivno'); sessions.reload(); };
  useEffect(() => stop, []);
  const start = async () => {
    setErr(''); setLines([]); setState('povezivanje…');
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); stream.current = s;
      const p = new RTCPeerConnection({ iceServers: [] }); pc.current = p;
      s.getTracks().forEach((t) => p.addTrack(t, s));
      p.ontrack = (e) => { if (audio.current) audio.current.srcObject = e.streams[0]; };
      const ch = p.createDataChannel('events'); dc.current = ch;
      ch.onmessage = (m) => { try { const ev = JSON.parse(m.data); if (ev.state) setState(ev.state); if (ev.text) setLines((x) => [...x, { role: ev.role ?? 'ai', text: ev.text }]); } catch { /* ignore */ } };
      p.onconnectionstatechange = () => { if (['failed', 'disconnected', 'closed'].includes(p.connectionState)) { if (pc.current === p) { setErr('Veza je prekinuta.'); stop(); } } };
      await p.setLocalDescription(await p.createOffer());
      await new Promise<void>((res) => { if (p.iceGatheringState === 'complete') return res(); p.addEventListener('icegatheringstatechange', () => p.iceGatheringState === 'complete' && res()); setTimeout(res, 2000); });
      const ans = await api<any>(`${base}/voice/offer`, { body: { sdp: p.localDescription!.sdp, type: 'offer' } });
      await p.setRemoteDescription({ type: 'answer', sdp: ans.sdp });
      setState('povezano');
    } catch (e) { setErr((e as Error).message); stop(); }
  };
  const toggleMic = () => { const m = !muted; stream.current?.getAudioTracks().forEach((t) => (t.enabled = !m)); setMuted(m); dc.current?.readyState === 'open' && dc.current.send(JSON.stringify({ type: 'mic', muted: m })); };
  const sendText = () => { if (!text.trim() || dc.current?.readyState !== 'open') return; dc.current.send(JSON.stringify({ type: 'text', text })); setText(''); };
  const v = st.data;
  return <div className="card"><h2>Glasovni asistent (WebRTC, u aplikaciji)</h2>
    {v?.previewNote && <p className="notice warn" role="note">{v.previewNote}</p>}
    {!v ? <Loading /> : !v.running ? <div className="notice warn">Glasovni servis nije pokrenut. {v.reason}</div> : <ul className="small">
      <li>VAD (detekcija govora): {v.vad?.available ? `aktivan — ${v.vad.label}` : `nije aktivan (${v.vad?.reason})`}</li>
      <li>STT (prepoznavanje govora): {v.stt?.available ? v.stt.label : <><Pill s="disabled">nije aktivno</Pill> {v.stt?.reason}</>}</li>
      <li>TTS (sinteza govora): {v.tts?.available ? v.tts.label : <><Pill s="disabled">nije aktivno</Pill> {v.tts?.reason}</>}</li></ul>}
    <p className="small muted">Glas ide isključivo između vašeg pregledača i lokalnog servisa na ovom računaru. Ovo nije telefonska linija (PSTN). Kada STT nije aktivan, pitanje možete otkucati — odgovor se i dalje izgovara (TTS) i prikazuje.</p>
    <div className="row"><button className="btn" onClick={() => pc.current ? stop() : start()}>{pc.current ? 'Završi razgovor' : 'Započni glasovni razgovor'}</button>
      <button className="btn sec" disabled={!pc.current} onClick={toggleMic} aria-pressed={muted}>{muted ? 'Uključi mikrofon' : 'Isključi mikrofon'}</button><span aria-live="polite">Status: <strong>{state}</strong></span></div>
    {err && <div className="notice err" role="alert">{err}</div>}
    <audio ref={audio} autoPlay />
    <div className="chatlog" aria-live="polite">{lines.map((l, i) => <div key={i} className={`bubble ${l.role === 'user' ? 'me' : ''}`}>{l.text}</div>)}</div>
    <form className="row" onSubmit={(e) => { e.preventDefault(); sendText(); }}><input aria-label="Otkucajte pitanje" style={{ flex: 1 }} value={text} onChange={(e) => setText(e.target.value)} placeholder="Otkucajte (rezervni unos kada STT nije aktivan)" disabled={!pc.current} /><button className="btn sec" disabled={!pc.current}>Pošalji</button></form>
    <details><summary className="small">Poslednje glasovne sesije</summary><ul className="small">{(sessions.data ?? []).map((s) => <li key={s.id}>{dt(s.created_at)} · {s.surface === 'app' ? 'aplikacija' : 'sajt'} · <Pill s={s.status} /> · {Array.isArray(s.turns) ? s.turns.length : 0} obrta{Array.isArray(s.turns) && s.turns.length > 0 && <ul>{s.turns.map((t: any, i: number) => <li key={i}><strong>{t.source === 'stt' ? 'Govor' : 'Tekst'}:</strong> {String(t.user ?? '')} → {String(t.assistant ?? '')}</li>)}</ul>}</li>)}</ul></details>
  </div>;
}
