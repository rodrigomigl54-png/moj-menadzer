import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useToast, Pill } from '../../ui';
import { EmptyState, Head, Icon } from '../components';
import { updateBiz, useBiz } from '../store';
import { CHANNEL_SR, DAY_SR, STATUS_SR, type BizData, type Channel, type ConvStatus } from '../types';
import { ago, money, nowIso, uid, when } from '../util';

/** Reply suggestion from Business Brain data by simple keyword rules (not a language model). */
export function suggestReply(b: BizData, question: string): { text: string; basis: string } {
  const q = question.toLowerCase(); const p = b.profile;
  const tone = b.facts.find((f) => f.category === 'brand')?.text ?? '';
  const hi = /„vi"|vi"|sa „vi|obraćanje sa/i.test(tone) ? 'Poštovani,' : 'Zdravo,';
  const findItem = [...b.services, ...b.products].filter((x) => x.active).find((x) => q.includes(x.name.toLowerCase().split(' ')[0].slice(0, 5)));
  if (/koliko|cen|košta|kosta/.test(q) && findItem) return { text: `${hi} cena za „${findItem.name}" je ${money(findItem.priceMinor)}.${'durationMin' in findItem && findItem.durationMin ? ` Trajanje je oko ${findItem.durationMin} minuta.` : ''} Javite nam se ako želite više informacija.`, basis: 'Katalog (cena)' };
  if (/radite|radno vreme|otvoreno|subot|nedelj/.test(q)) {
    const open = p.hours.filter((h) => !h.closed);
    if (open.length) return { text: `${hi} radimo: ${open.map((h) => `${DAY_SR[h.day]} ${h.open}–${h.close}`).join(', ')}.${p.hours.some((h) => h.closed) ? ` Ne radimo: ${p.hours.filter((h) => h.closed).map((h) => DAY_SR[h.day]).join(', ')}.` : ''}`, basis: 'Profil (radno vreme)' };
  }
  if (/gde|adres|nalazite|lokacij/.test(q) && p.address) return { text: `${hi} nalazimo se na adresi ${p.address}${p.city ? `, ${p.city}` : ''}.`, basis: 'Profil (adresa)' };
  const rule = b.facts.find((f) => (f.category === 'policy' || f.category === 'faq') && q.split(/\W+/).some((w) => w.length > 4 && (f.title + ' ' + f.text).toLowerCase().includes(w.slice(0, 5))));
  if (rule) return { text: `${hi} ${rule.text}`, basis: `Business Brain („${rule.title}")` };
  if (/termin|zakaz|rezerv/.test(q)) return { text: `${hi} hvala na poruci! Javite nam koji dan i okvirno vreme vam odgovaraju, pa ćemo potvrditi slobodan termin.${p.phone ? ` Možete nas dobiti i na ${p.phone}.` : ''}`, basis: 'Šablon (zakazivanje)' };
  return { text: `${hi} hvala na poruci! Odgovorićemo vam u najkraćem roku.`, basis: 'Opšti šablon — u Business Brain-u nema odgovora na ovo pitanje' };
}

const SAMPLE_QUESTIONS = ['Da li radite nedeljom?', 'Koliko košta {item}?', 'Gde se nalazite?', 'Da li mogu da zakažem termin za petak?', 'Koliko traje dostava?'];
const SAMPLE_NAMES = ['Kupac Demo A.', 'Kupac Demo B.', 'Kupac Demo C.', 'Kupac Demo D.'];

export function InboxPage() {
  const b = useBiz(); const { push } = useToast();
  const [sel, setSel] = useState<string | null>(null); const [q, setQ] = useState('');
  const [status, setStatus] = useState<'' | ConvStatus>(''); const [channel, setChannel] = useState<'' | Channel>('');
  const [reply, setReply] = useState(''); const [basis, setBasis] = useState<string | null>(null);
  const threadRef = useRef<HTMLDivElement>(null);
  const list = useMemo(() => [...b.conversations]
    .filter((c) => (!status || c.status === status) && (!channel || c.channel === channel) && (!q.trim() || `${c.customer} ${c.messages.map((m) => m.text).join(' ')}`.toLowerCase().includes(q.trim().toLowerCase())))
    .sort((x, y) => (y.messages.at(-1)?.at ?? '').localeCompare(x.messages.at(-1)?.at ?? '')), [b.conversations, status, channel, q]);
  const c = b.conversations.find((x) => x.id === sel) ?? null;
  useEffect(() => { if (sel && !b.conversations.some((x) => x.id === sel)) setSel(null); }, [b.conversations, sel]);
  useEffect(() => { threadRef.current?.scrollTo(0, threadRef.current.scrollHeight); }, [c?.messages.length, sel]);
  const open = (id: string) => { setSel(id); setReply(''); setBasis(null); updateBiz((x) => { const k = x.conversations.find((y) => y.id === id); if (k) k.unread = false; }); };
  const send = (e: FormEvent) => {
    e.preventDefault(); if (!c || !reply.trim()) return;
    updateBiz((x) => { const k = x.conversations.find((y) => y.id === c.id)!; k.messages.push({ id: uid(), from: 'owner', text: reply.trim(), at: nowIso() }); if (k.status === 'open') k.status = 'waiting'; }, `Inbox: simuliran odgovor kupcu ${c.customer} (${CHANNEL_SR[c.channel]}).`);
    setReply(''); setBasis(null); push('ok', 'Odgovor je dodat u razgovor (simulacija — ništa nije poslato).');
  };
  const setSt = (s: ConvStatus) => { if (!c) return; updateBiz((x) => { x.conversations.find((y) => y.id === c.id)!.status = s; }, `Inbox: razgovor sa ${c.customer} → ${STATUS_SR[s]}.`); push('ok', `Status: ${STATUS_SR[s]}.`); };
  const simulate = () => {
    const item = [...b.services, ...b.products][Math.floor(Math.random() * Math.max(1, b.services.length + b.products.length))];
    const text = SAMPLE_QUESTIONS[Math.floor(Math.random() * SAMPLE_QUESTIONS.length)].replace('{item}', item ? item.name.toLowerCase() : 'usluga');
    const ch = (['whatsapp', 'instagram', 'facebook', 'email', 'web'] as Channel[])[Math.floor(Math.random() * 5)];
    const id = uid();
    updateBiz((x) => { x.conversations.push({ id, channel: ch, customer: SAMPLE_NAMES[x.conversations.length % SAMPLE_NAMES.length], status: 'open', unread: true, messages: [{ id: uid(), from: 'customer', text, at: nowIso() }] }); }, `Inbox: stigao simulirani upit (${CHANNEL_SR[ch]}).`);
    push('info', `Novi simulirani upit preko kanala ${CHANNEL_SR[ch]}.`);
  };
  const lastCustomer = c ? [...c.messages].reverse().find((m) => m.from === 'customer') : undefined;
  return <>
    <Head title="Inbox (demo)" sub="Objedinjeni razgovori sa kupcima. U ovoj fazi svi razgovori i kanali su SIMULIRANI: ništa ne stiže od stvarnih kupaca i ništa se ne šalje." actions={<button className="btn sec" onClick={simulate}><Icon n="plus" />Simuliraj novi upit</button>} />
    <div className="notice warn small" style={{ marginBottom: 14 }} role="note"><strong>Simulirana komunikacija.</strong> Nijedan kanal (WhatsApp, Instagram, Facebook, email) nije povezan. Imena kupaca su izmišljena.</div>
    <div className="inbox">
      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <div style={{ padding: 12, display: 'grid', gap: 8, borderBottom: '1px solid var(--border)' }}>
          <input type="search" placeholder="Pretraži razgovore…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Pretraga razgovora" />
          <div className="row" style={{ gap: 6 }}>
            <select value={status} onChange={(e) => setStatus(e.target.value as any)} aria-label="Filter po statusu"><option value="">Svi statusi</option>{(Object.keys(STATUS_SR) as ConvStatus[]).map((s) => <option key={s} value={s}>{STATUS_SR[s]}</option>)}</select>
            <select value={channel} onChange={(e) => setChannel(e.target.value as any)} aria-label="Filter po kanalu"><option value="">Svi kanali</option>{(Object.keys(CHANNEL_SR) as Channel[]).map((s) => <option key={s} value={s}>{CHANNEL_SR[s]}</option>)}</select>
          </div></div>
        {list.length === 0 ? <EmptyState icon="inbox" title="Nema razgovora" text={b.conversations.length ? 'Nijedan razgovor ne odgovara filteru.' : 'Kliknite „Simuliraj novi upit".'} /> :
          <div role="list">{list.map((x) => <button key={x.id} role="listitem" className={`conv${x.id === sel ? ' sel' : ''}${x.unread ? ' unread' : ''}`} onClick={() => open(x.id)} data-conv={x.customer}>
            <span className="n">{x.customer}<span className="chip">{CHANNEL_SR[x.channel]}</span></span>
            <span className="small muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{x.messages.at(-1)?.from === 'owner' ? 'Vi: ' : ''}{x.messages.at(-1)?.text}</span>
            <span className="row tiny muted" style={{ gap: 6 }}><Pill s={x.status === 'resolved' ? 'ok' : x.status === 'waiting' ? 'info' : 'warn'}>{STATUS_SR[x.status]}</Pill>{ago(x.messages.at(-1)!.at)}</span>
          </button>)}</div>}
      </div>
      <div className="card">
        {!c ? <EmptyState icon="inbox" title="Izaberite razgovor" text="Otvorite razgovor sa leve strane da vidite poruke, promenite status ili pripremite odgovor." /> : <div className="stack">
          <div className="card-h" style={{ marginBottom: 0 }}><h2>{c.customer} <span className="chip">{CHANNEL_SR[c.channel]} · simulacija</span></h2>
            <div className="seg" role="group" aria-label="Status razgovora">{(Object.keys(STATUS_SR) as ConvStatus[]).map((s) => <button key={s} aria-pressed={c.status === s} onClick={() => setSt(s)}>{STATUS_SR[s]}</button>)}</div></div>
          <div className="thread" ref={threadRef} aria-live="polite">{c.messages.map((m) => <div key={m.id} className={`bub ${m.from === 'customer' ? 'c' : 'o'}`}>{m.text}<span className="meta">{m.from === 'owner' ? 'Vi · simulirano, nije poslato · ' : ''}{when(m.at)}</span></div>)}</div>
          <form className="form" onSubmit={send}>
            <textarea rows={3} value={reply} onChange={(e) => { setReply(e.target.value); setBasis(null); }} placeholder="Napišite odgovor…" aria-label="Odgovor" maxLength={1000} />
            {basis && <span className="small muted">Predlog po pravilima iz: {basis}. Proverite tekst pre slanja — nije AI model.</span>}
            <div className="row">
              <button type="button" className="btn sec" disabled={!lastCustomer || b.stopped || !b.agents.communication?.enabled} onClick={() => { const s = suggestReply(b, lastCustomer!.text); setReply(s.text); setBasis(s.basis); }} title={b.stopped ? 'Agenti su zaustavljeni' : undefined}><Icon n="spark" />Predloži odgovor</button>
              <button className="btn" type="submit" disabled={!reply.trim()}><Icon n="send" />Pošalji (simulacija)</button>
              {(b.stopped || !b.agents.communication?.enabled) && <span className="small muted">Predlozi su isključeni ({b.stopped ? 'hitno zaustavljanje' : 'agent je isključen'}) — <Link to="/menadzer">AI menadžer</Link>.</span>}
            </div>
          </form>
        </div>}
      </div>
    </div>
  </>;
}
