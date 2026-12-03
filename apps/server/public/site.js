/* Moj Menadžer — generated site runtime (cart, checkout, inquiry, chat, voice). No third-party code. */
(function () {
  'use strict';
  var body = document.body, api = body.dataset.mmApi, slug = body.dataset.mmSlug, base = body.dataset.mmBase, mode = body.dataset.mmMode;
  if (!api) return;
  var KEY = 'mm_cart_' + slug;
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function fmt(minor, cur) { return new Intl.NumberFormat('sr-Latn-RS', { style: 'currency', currency: cur || 'RSD' }).format(minor / 100); }
  function post(path, data) {
    return fetch(api + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.message || 'Greška'); return j; }); });
  }
  function cart() { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) { return []; } }
  function save(c) { localStorage.setItem(KEY, JSON.stringify(c)); count(); }
  function count() { var n = cart().reduce(function (s, i) { return s + i.qty; }, 0); $$('[data-cart-count]').forEach(function (el) { el.textContent = n; }); }
  $$('[data-add]').forEach(function (b) {
    b.addEventListener('click', function () {
      var c = cart(), id = b.dataset.add, f = c.find(function (i) { return i.productId === id; });
      if (f) f.qty = Math.min(100, f.qty + 1); else c.push({ productId: id, qty: 1, name: b.dataset.name });
      save(c); b.textContent = 'Dodato ✓'; setTimeout(function () { b.textContent = 'Dodaj u korpu'; }, 1200);
    });
  });
  count();

  // ── checkout ──
  var form = $('[data-checkout]');
  if (form) {
    var linesEl = $('[data-cart-lines]'), totals = $('[data-totals]'), status = $('[data-status]', form), quote = null;
    function refresh() {
      var c = cart();
      if (!c.length) { linesEl.innerHTML = '<p class="muted">Korpa je prazna.</p>'; form.hidden = true; return; }
      var rate = (form.querySelector('input[name=rate]:checked') || {}).value || null;
      post('/quote', { items: c.map(function (i) { return { productId: i.productId, qty: i.qty }; }), shippingRateId: rate }).then(function (q) {
        quote = q; form.hidden = false;
        linesEl.innerHTML = '<table><tbody>' + q.lines.map(function (l) {
          return '<tr><td>' + esc(l.name) + '</td><td><label class="skip" for="q' + l.productId + '">Količina</label><input id="q' + l.productId + '" type="number" min="0" max="100" value="' + l.qty + '" data-qty="' + l.productId + '" style="width:80px"></td><td>' + fmt(l.totalMinor, q.currency) + '</td></tr>';
        }).join('') + '</tbody></table>';
        $$('[data-qty]').forEach(function (inp) { inp.addEventListener('change', function () { var c = cart().map(function (i) { if (i.productId === inp.dataset.qty) i.qty = Math.max(0, Math.min(100, +inp.value || 0)); return i; }).filter(function (i) { return i.qty > 0; }); save(c); refresh(); }); });
        var sh = $('[data-shipping]', form); sh.hidden = !q.needsShipping;
        if (q.needsShipping) {
          var cur = rate;
          $('[data-rates]', form).innerHTML = q.shippingOptions.map(function (o, i) { return '<label class="check"><input type="radio" name="rate" value="' + o.id + '"' + ((cur ? cur === o.id : i === 0) ? ' checked' : '') + ' data-kind="' + o.kind + '"> ' + esc(o.name) + ' — ' + (o.amountMinor ? fmt(o.amountMinor, q.currency) : 'besplatno') + '</label>'; }).join('');
          $$('input[name=rate]', form).forEach(function (r) { r.addEventListener('change', refresh); });
          if (!cur && q.shippingOptions.length) return refresh();
          var pick = form.querySelector('input[name=rate]:checked'); $('[data-address]', form).hidden = pick && pick.dataset.kind === 'pickup';
        }
        $('[data-cod]', form).hidden = q.lines.some(function (l) { return l.kind !== 'physical'; });
        totals.innerHTML = '<p>Međuzbir: ' + fmt(q.subtotalMinor, q.currency) + '<br>Dostava: ' + fmt(q.shippingMinor, q.currency) + '<br><strong>Ukupno: ' + fmt(q.totalMinor, q.currency) + '</strong></p>';
      }).catch(function (e) { linesEl.innerHTML = '<p role="alert">' + esc(e.message) + '</p>'; });
    }
    form.addEventListener('submit', function (ev) {
      ev.preventDefault(); if (mode !== 'published') { status.textContent = 'Ovo je pregled nacrta — narudžbine su moguće samo na objavljenom sajtu.'; return; }
      var fd = new FormData(form), rate = fd.get('rate');
      var payload = { items: cart().map(function (i) { return { productId: i.productId, qty: i.qty }; }), customer: { name: fd.get('name'), email: fd.get('email') }, paymentMethod: fd.get('paymentMethod'),
        shippingRateId: quote && quote.needsShipping ? rate : null, acceptTerms: fd.get('acceptTerms') === 'on', consentMarketing: fd.get('consentMarketing') === 'on' };
      if (fd.get('phone')) payload.customer.phone = fd.get('phone');
      if (quote && quote.needsShipping && !$('[data-address]', form).hidden) payload.address = { street: fd.get('street'), city: fd.get('city'), postalCode: fd.get('postalCode'), country: 'RS' };
      status.textContent = 'Šaljem narudžbinu…';
      post('/checkout', payload).then(function (r) { localStorage.removeItem(KEY); location.href = r.next; }).catch(function (e) { status.textContent = e.message; });
    });
    refresh();
  }

  // ── inquiry forms ──
  $$('form[data-inquiry]').forEach(function (f) {
    f.addEventListener('submit', function (ev) {
      ev.preventDefault(); var fd = new FormData(f), st = $('[data-status]', f);
      post('/inquiry', { name: fd.get('name'), contact: fd.get('contact'), message: fd.get('message'), consentMarketing: fd.get('consentMarketing') === 'on' })
        .then(function () { st.textContent = 'Hvala! Vaš upit je primljen.'; f.reset(); }).catch(function (e) { st.textContent = e.message; });
    });
  });

  // ── chat ──
  var vid = localStorage.getItem('mm_vid') || (Math.random().toString(36).slice(2) + Date.now().toString(36)); localStorage.setItem('mm_vid', vid);
  var panel = $('#mm-chat'), toggle = $('[data-chat-toggle]');
  function add(text, who) { var log = $('.mm-log', panel); var d = document.createElement('div'); d.className = 'mm-msg ' + who; d.textContent = text; log.appendChild(d); log.scrollTop = log.scrollHeight; }
  if (panel && toggle) {
    toggle.addEventListener('click', function () { var o = panel.classList.toggle('open'); toggle.setAttribute('aria-expanded', o); if (o) { $('input', panel).focus(); if (!$('.mm-msg', panel)) add('Zdravo! Pitajte me za radno vreme, adresu, usluge ili cene.', 'ai'); } });
    $('form', panel).addEventListener('submit', function (ev) {
      ev.preventDefault(); var inp = $('input', panel), t = inp.value.trim(); if (!t) return; inp.value = ''; add(t, 'me');
      post('/chat', { visitorId: vid, text: t }).then(function (r) { add(r.reply, 'ai'); }).catch(function (e) { add('Greška: ' + e.message, 'ai'); });
    });
  }

  // ── voice (WebRTC to local voice service; browser ↔ server audio, no third party) ──
  var vb = $('[data-voice]'), pc = null, stream = null;
  if (vb) vb.addEventListener('click', function () {
    if (pc) { stop(); return; }
    vb.textContent = 'Povezivanje…';
    navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }).then(function (s) {
      stream = s; pc = new RTCPeerConnection({ iceServers: [] });
      s.getTracks().forEach(function (t) { pc.addTrack(t, s); });
      var audio = new Audio(); audio.autoplay = true; pc.ontrack = function (e) { audio.srcObject = e.streams[0]; };
      var dc = pc.createDataChannel('events'); dc.onmessage = function (m) { try { var ev = JSON.parse(m.data); if (ev.text && panel) { panel.classList.add('open'); add(ev.text, ev.role === 'user' ? 'me' : 'ai'); } if (ev.state) vb.textContent = '🎙 ' + ev.state + ' (kliknite za kraj)'; } catch (e) {} };
      pc.onconnectionstatechange = function () { if (pc && (pc.connectionState === 'failed' || pc.connectionState === 'disconnected')) { vb.textContent = 'Veza prekinuta'; stop(); } };
      return pc.createOffer().then(function (o) { return pc.setLocalDescription(o); }).then(function () { return new Promise(function (res) { if (pc.iceGatheringState === 'complete') res(); else pc.addEventListener('icegatheringstatechange', function () { if (pc.iceGatheringState === 'complete') res(); }); setTimeout(res, 2000); }); })
        .then(function () { return post('/voice/offer', { sdp: pc.localDescription.sdp, type: pc.localDescription.type, visitorId: vid }); })
        .then(function (ans) { vb.setAttribute('aria-pressed', 'true'); vb.textContent = '🎙 Slušam… (kliknite za kraj)'; return pc.setRemoteDescription(ans); });
    }).catch(function (e) { vb.textContent = '🎙 Glas nije dostupan: ' + (e.message || e); stop(true); });
  });
  function stop(keep) { if (pc) pc.close(); pc = null; if (stream) stream.getTracks().forEach(function (t) { t.stop(); }); stream = null; if (vb) { vb.setAttribute('aria-pressed', 'false'); if (!keep) vb.textContent = '🎙 Glasovni asistent'; } }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
})();
