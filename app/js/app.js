/* Onda — interface de la télécommande. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clamp = v => Math.max(0, Math.min(1, v));
  const pct = v => Math.round(clamp(v) * 100);
  const LS = { get: (k, d) => { try { const v = localStorage.getItem('onda.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set: (k, v) => { try { localStorage.setItem('onda.' + k, JSON.stringify(v)); } catch (e) { /* plein */ } } };
  const two = n => String(n).padStart(2, '0');
  const hms = ms => { const s = Math.max(0, Math.floor(ms / 1000)); return `${two(Math.floor(s / 3600))}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`; };
  const mmss = sec => { sec = Math.max(0, Math.floor(sec || 0)); const h = Math.floor(sec / 3600); return h ? `${h}:${two(Math.floor(sec / 60) % 60)}:${two(sec % 60)}` : `${Math.floor(sec / 60)}:${two(sec % 60)}`; };
  const dur = ms => { const s = Math.round(ms / 1000); if (s < 60) return s + ' s'; const m = Math.floor(s / 60); if (m < 60) return m + ' min' + (s % 60 ? ' ' + two(s % 60) : ''); return Math.floor(m / 60) + ' h ' + two(m % 60); };
  const fadeLabel = ms => !ms ? 'Instantané' : ms < 1000 ? '0,' + Math.round(ms / 100) + ' s' : String(ms / 1000).replace('.', ',') + ' s';

  const PAGES = { live: 'Direct', mixer: 'Mixeur', deck: 'Deck', settings: 'Réglages' };
  const COLORS = ['aqua', 'blue', 'violet', 'pink', 'red', 'amber', 'lime', 'slate'];
  const ACCENTS = [['lagon', 'Lagon', '#2de2c5', '#4f7dff'], ['neon', 'Néon', '#c084fc', '#fb7185'], ['ember', 'Braise', '#ffc24b', '#ff4466'], ['lime', 'Lime', '#c6f432', '#2de2c5'], ['ice', 'Glacier', '#a5f3fc', '#a5b4fc'], ['mono', 'Platine', '#ffffff', '#9aa1b5']];
  const PAD_ICONS = ['music', 'clap', 'horn', 'drum', 'bell', 'trophy', 'down', 'wind', 'timer', 'bubble', 'coin', 'heart', 'sparkle', 'laugh', 'fire', 'gift', 'star', 'bolt', 'mic', 'cam', 'live', 'talk', 'coffee', 'flag', 'moon', 'headphones', 'keyboard', 'target', 'x'];
  const SCENE_ICONS = ['live', 'talk', 'coffee', 'flag', 'star', 'music', 'moon', 'bolt', 'mic', 'headphones', 'cam', 'gift', 'fire', 'heart', 'trophy', 'sparkle'];

  const S = {
    mode: null, online: false, everOnline: false, local: false, offset: 0,
    audio: null, media: null, scenes: [], macros: [], sounds: [], builtins: [], playing: [], running: new Set(),
    music: [], hidden: [], order: [], pins: [], name: '', engine: 'starting', player: false, voices: [],
    duck: { on: false, amount: 0.25, threshold: -36, release: 900, active: false }, limit: { out: 1 }, live: { start: null, last: 0 }, timer: { end: null },
    soundVol: 0.8, tts: { voice: '', rate: 1, vol: 1 }, hotkeys: {}, hotkeyErrors: [], panic: false, solo: null, undo: false,
    icons: {}, covers: {}, lv: { o: 0, i: 0, a: {} }, pair: null,
    activeScene: LS.get('scene', null), mediaApp: null, page: 'live', deckTab: LS.get('deckTab', 'sounds'), mxFilter: LS.get('mxFilter', 'all'),
    editScenes: false, editDeck: false, showHidden: false, sheet: null,
  };
  let demo = null;
  const send = m => (S.mode === 'demo' ? demo && demo.send(m) : Link.send(m));
  const serverNow = () => Date.now() + S.offset;

  /* ───────── Utilitaires d'interface ───────── */
  let toastTimer = null;
  function toast(text, kind, action) {
    const t = $('toast');
    t.innerHTML = `<span>${esc(text)}</span>${action ? `<button class="t-act" type="button">${action.icon ? Icon(action.icon) : ''}${esc(action.label)}</button>` : ''}`;
    t.className = 'toast show' + (kind ? ' ' + kind : '') + (action ? ' has-act' : '');
    if (action) t.querySelector('.t-act').addEventListener('click', () => { t.className = 'toast'; action.run(); });
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.className = 'toast' + (kind ? ' ' + kind : ''); }, action ? 5000 : 2400);
  }
  function fillIcons(root) { (root || document).querySelectorAll('[data-ic]').forEach(el => { el.innerHTML = Icon(el.dataset.ic); }); }
  function buzz(p) { if (LS.get('haptics', true) && navigator.vibrate) try { navigator.vibrate(p || 12); } catch (e) { /* */ } }
  function setAccent(a) { document.documentElement.dataset.accent = a; LS.set('accent', a); const meta = document.querySelector('meta[name="theme-color"]'); if (meta) meta.content = '#05060b'; }

  /* ───────── Faders (horizontaux sur téléphone, verticaux dans la console du PC) ───────── */
  const faders = new Set();
  function makeFader(el, target, opts) {
    opts = opts || {};
    el.innerHTML = '<div class="f-ticks"></div><div class="f-fill"></div><div class="f-meter"></div><div class="f-knob"></div><span class="f-val"></span>';
    el.tabIndex = 0;
    el.setAttribute('role', 'slider');
    el.setAttribute('aria-valuemin', '0');
    el.setAttribute('aria-valuemax', '100');
    if (opts.label) el.setAttribute('aria-label', opts.label);
    const f = { el, target, v: 0, lock: 0, drag: null, sent: 0, timer: null, m: 0, pk: 0, pkT: 0, onChange: opts.onChange, onSend: opts.send, meter: opts.meter, led: opts.led || null, valEl: opts.valEl || null, fmt: opts.fmt };
    el._f = f;
    const val = el.querySelector('.f-val');
    f.render = () => {
      el.style.setProperty('--v', f.v.toFixed(4));
      const txt = f.fmt ? f.fmt(f.v) : pct(f.v) + '<small>%</small>';
      val.innerHTML = txt;
      if (f.valEl) f.valEl.innerHTML = txt;
      el.setAttribute('aria-valuenow', pct(f.v));
    };
    const push = () => { f.sent = Date.now(); if (f.onSend) f.onSend(f.v); else send({ t: 'vol', target: f.target, v: f.v }); };
    f.local = v => {
      f.v = clamp(v); f.render(); f.lock = Date.now() + 900;
      if (f.onChange) f.onChange(f.v);
      if (f.onChange && !f.onSend) return;
      clearTimeout(f.timer);
      if (Date.now() - f.sent > 45) push(); else f.timer = setTimeout(push, 50);
    };
    f.remote = (v, muted, ducked) => {
      el.classList.toggle('muted', !!muted);
      el.classList.toggle('ducked', !!ducked);
      if (f.drag || Date.now() < f.lock) return;
      f.v = clamp(v); f.render();
    };
    el.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      f.drag = { x: e.clientX, y: e.clientY, v: f.v, moved: false, id: e.pointerId, vert: el.clientHeight > el.clientWidth * 1.3 };
      try { el.setPointerCapture(e.pointerId); } catch (err) { /* */ }
    });
    el.addEventListener('pointermove', e => {
      const d = f.drag; if (!d || d.id !== e.pointerId) return;
      const delta = d.vert ? d.y - e.clientY : e.clientX - d.x;
      if (!d.moved && Math.abs(delta) < 4) return;
      d.moved = true; el.classList.add('drag');
      f.local(d.v + delta / Math.max(d.vert ? 80 : 120, d.vert ? el.clientHeight : el.clientWidth));
    });
    const end = e => {
      const d = f.drag; if (!d || (e && d.id !== e.pointerId)) return;
      f.drag = null; el.classList.remove('drag');
      if (d.moved && (!f.onChange || f.onSend)) { clearTimeout(f.timer); push(); }
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('dblclick', () => { if (opts.reset != null) f.local(opts.reset); });
    el.addEventListener('keydown', e => {
      const step = e.shiftKey ? 0.1 : 0.02;
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { f.local(f.v + step); e.preventDefault(); }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { f.local(f.v - step); e.preventDefault(); }
    });
    el.addEventListener('wheel', e => { e.preventDefault(); f.local(f.v + (e.deltaY < 0 ? 0.02 : -0.02)); }, { passive: false });
    faders.add(f);
    f.render();
    return f;
  }
  function dropFader(el) { if (el && el._f) faders.delete(el._f); }

  // Niveaux en direct (échelle de 60 dB, retombée douce, crête maintenue)
  const toDb = p => (p > 0.000001 ? 20 * Math.log10(p) : -120);
  const lvl = p => clamp((toDb(p) + 60) / 60);
  let micDisp = 0, micPk = 0, micPkT = 0;
  const micHist = [];
  function frame() {
    const now = performance.now();
    for (const f of faders) {
      if (!f.meter) continue;
      const t = lvl(f.meter());
      f.m = t > f.m ? t : Math.max(t, f.m - 0.03);
      f.el.style.setProperty('--m', f.m.toFixed(3));
      if (f.led) {
        if (t >= f.pk) { f.pk = t; f.pkT = now; } else if (now - f.pkT > 1100) f.pk = Math.max(t, f.pk - 0.012);
        f.led.style.setProperty('--m', f.m.toFixed(3));
        f.led.style.setProperty('--pk', f.pk.toFixed(3));
      }
    }
    const a = S.audio, micOn = a && a.in && !a.in.mute;
    const t = micOn ? lvl(S.lv.i) : 0;
    micDisp = t > micDisp ? t : Math.max(t, micDisp - 0.035);
    if (t >= micPk) { micPk = t; micPkT = now; } else if (now - micPkT > 1200) micPk = Math.max(t, micPk - 0.01);
    $('micBtn').style.setProperty('--lv', micDisp.toFixed(3));
    const mm = $('micMeter');
    mm.style.setProperty('--m', micDisp.toFixed(3));
    mm.style.setProperty('--pk', micPk.toFixed(3));
    requestAnimationFrame(frame);
  }
  // Qualité du niveau micro (sur les 3 dernières secondes)
  setInterval(() => {
    const a = S.audio, inn = a && a.in;
    const q = $('micQuality');
    if (!inn) { q.className = 'tag'; q.textContent = ''; return; }
    if (inn.mute) { q.className = 'tag bad'; q.innerHTML = Icon('micOff') + 'Coupé'; micHist.length = 0; return; }
    micHist.push(toDb(S.lv.i)); while (micHist.length > 15) micHist.shift();
    const max = Math.max(...micHist);
    let cls = 'good', txt = 'Bon niveau';
    if (max < -55) { cls = ''; txt = 'Silence'; } else if (max < -36) { cls = 'warn'; txt = 'Trop faible'; } else if (max > -1.2) { cls = 'bad'; txt = 'Sature'; }
    q.className = 'tag' + (cls ? ' ' + cls : '');
    q.innerHTML = `<span class="dot" style="background:currentColor"></span>${txt}`;
  }, 200);

  /* ───────── Navigation ───────── */
  function go(p) {
    if (!PAGES[p]) p = 'live';
    const changed = S.page !== p;
    S.page = p; LS.set('page', p);
    $('console').dataset.page = p;
    $('pageTitle').textContent = PAGES[p];
    document.querySelectorAll('[data-go]').forEach(b => b.classList.toggle('on', b.dataset.go === p));
    if (p === 'settings') renderSettings();
    if (changed) window.scrollTo(0, 0);
  }

  /* ───────── Mise en page de Direct : 1, 2 ou 3 colonnes ───────── */
  const LIVE_COLS = {
    1: [['mic-card', 'np', 'out-card', 'quick-card', 'scenes-card', 'pins-card', 'clock-card']],
    2: [['mic-card', 'clock-card', 'pins-card'], ['np', 'out-card', 'quick-card', 'scenes-card']],
    3: [['mic-card', 'clock-card'], ['np', 'out-card', 'scenes-card'], ['quick-card', 'pins-card']],
  };
  let liveCols = 0;
  function layoutLive() {
    const n = window.innerWidth >= 1320 ? 3 : window.innerWidth >= 900 ? 2 : 1;
    if (n === liveCols) return;
    liveCols = n;
    const page = document.querySelector('.page-live');
    const panels = {};
    page.querySelectorAll('.panel').forEach(p => { panels[[...p.classList].find(c => LIVE_COLS[1][0].includes(c))] = p; });
    page.innerHTML = '';
    LIVE_COLS[n].forEach(list => {
      const col = document.createElement('div');
      col.className = 'lcol';
      list.forEach(k => { if (panels[k]) col.appendChild(panels[k]); });
      page.appendChild(col);
    });
  }
  window.addEventListener('resize', layoutLive);

  /* ───────── Direct : micro ───────── */
  let fIn, fOut, fSb;
  function setMic(mute) {
    const a = S.audio; if (!a || !a.in) return;
    a.in.mute = mute; renderMic(); buzz(mute ? [8, 40, 8] : 12);
    send({ t: 'mute', target: 'in', v: mute });
  }
  function holdable(btn, onTap, onHoldStart, onHoldEnd) {
    let timer = null, held = false, down = false;
    btn.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      down = true; held = false;
      try { btn.setPointerCapture(e.pointerId); } catch (err) { /* */ }
      timer = setTimeout(() => { if (!down) return; held = true; btn.classList.add('hold'); onHoldStart(); }, 320);
    });
    const up = () => {
      if (!down) return;
      down = false; clearTimeout(timer); btn.classList.remove('hold');
      if (held) onHoldEnd(); else if (onTap) onTap();
    };
    btn.addEventListener('pointerup', up);
    btn.addEventListener('pointercancel', () => { if (down && held) { down = false; btn.classList.remove('hold'); onHoldEnd(); } down = false; clearTimeout(timer); });
    btn.addEventListener('contextmenu', e => e.preventDefault());
    btn.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && onTap) { e.preventDefault(); onTap(); } });
  }
  let coughing = false;
  function coughStart() { const a = S.audio; if (!a || !a.in || a.in.mute) return; coughing = true; setMic(true); $('qHold').classList.add('hot'); }
  function coughEnd() { $('qHold').classList.remove('hot'); if (coughing) { coughing = false; setMic(false); } }

  function renderMic() {
    const a = S.audio, inn = a && a.in;
    const btn = $('micBtn'), card = $('micCard');
    btn.classList.toggle('unknown', !inn);
    btn.classList.toggle('muted', !!(inn && inn.mute));
    card.classList.toggle('muted', !!(inn && inn.mute));
    btn.setAttribute('aria-pressed', inn && inn.mute ? 'true' : 'false');
    btn.setAttribute('aria-label', inn && inn.mute ? 'Rouvrir le micro' : 'Couper le micro');
    const ic = inn && inn.mute ? 'micOff' : 'mic';
    if ($('micIcon')._ic !== ic) { $('micIcon').innerHTML = Icon(ic); $('micIcon')._ic = ic; }
    $('micState').textContent = !inn ? 'Aucun micro' : inn.mute ? 'Micro coupé' : 'Micro ouvert';
    $('micName').textContent = inn ? inn.name : '';
    $('faderIn').classList.toggle('disabled', !inn);
    if (inn) fIn.remote(inn.vol, inn.mute);
    const rm = $('railMic');
    if (rm) { rm.classList.toggle('muted', !!(inn && inn.mute)); rm.innerHTML = Icon(ic); }
    const dot = document.querySelector('.dock [data-go="live"] .mic-dot');
    if (dot) dot.hidden = !(inn && inn.mute);
    const ms = mixStrips.get('#in'); if (ms) updateStrip(ms, { name: 'Micro', vol: inn ? inn.vol : 0, mute: inn && inn.mute, sub: inn ? inn.name : 'Aucun micro' });
  }
  function renderOut() {
    const o = S.audio && S.audio.out;
    const b = $('outMute');
    b.innerHTML = Icon(o && o.mute ? 'speakerOff' : 'speaker');
    b.classList.toggle('muted', !!(o && o.mute));
    $('outName').innerHTML = `${Icon('headphones')}<span>${esc(o ? o.name : 'Aucune sortie audio')}</span>`;
    $('faderOut').classList.toggle('disabled', !o);
    if (o) fOut.remote(o.vol, o.mute);
    const lt = $('limitTag');
    lt.hidden = !(S.limit && S.limit.out < 1);
    lt.innerHTML = `${Icon('lock')}Max ${pct(S.limit.out)} %`;
    lt.className = 'tag warn';
    const ms = mixStrips.get('#out'); if (ms) updateStrip(ms, { name: 'Général', vol: o ? o.vol : 0, mute: o && o.mute, sub: o ? o.name : '' });
  }
  function renderAuto() {
    const d = S.duck;
    $('qDuck').classList.toggle('on', !!d.on);
    $('qDuckS').textContent = !d.on ? 'Désactivé' : d.active ? 'Musique baissée' : 'Prêt';
    $('micTh').style.setProperty('--th', clamp((d.threshold + 60) / 60).toFixed(3));
    $('micTh').hidden = !d.on;
    const dt = $('duckTag');
    dt.hidden = !d.active;
    dt.innerHTML = `${Icon('duck')}Musique baissée`;
    $('panicBtn').classList.toggle('on', !!S.panic);
    $('panicBar').hidden = !S.panic;
    const so = $('soloOff');
    const soloApp = S.solo && ((S.audio && S.audio.apps) || []).find(x => x.key === S.solo);
    so.hidden = !S.solo;
    so.innerHTML = `${Icon('solo')}Solo : ${esc(soloApp ? soloApp.name : S.solo || '')}<span style="opacity:.6">✕</span>`;
    so.classList.add('on');
    const ub = $('undoBtn');
    ub.hidden = !S.undo;
    ub.innerHTML = `${Icon('undo')}Annuler`;
  }

  /* ───────── Lecture en cours ───────── */
  function currentMedia() {
    const m = S.media; if (!m || !m.sessions || !m.sessions.length) return null;
    return m.sessions.find(s => s.app === S.mediaApp) || m.sessions.find(s => s.app === m.current) || m.sessions.find(s => s.status === 'playing') || m.sessions[0];
  }
  function mediaPos(s) {
    if (!s || !s.dur) return 0;
    let p = s.pos || 0;
    if (s.status === 'playing' && S.media && S.media.at) p += (serverNow() - S.media.at) / 1000;
    return Math.min(s.dur, Math.max(0, p));
  }
  let seekDrag = null;
  function renderMedia() {
    const s = currentMedia();
    $('mediaTitle').textContent = s ? (s.title || s.name) : 'Aucune lecture';
    $('mediaArtist').textContent = s ? s.artist : 'Lance de la musique sur le PC';
    $('mediaApp').innerHTML = s ? `${Icon('music')}${esc(s.name)}` : '';
    const cov = s && s.cover && S.covers[s.cover];
    const c = $('cover');
    if (c._cov !== (cov || '')) {
      c._cov = cov || '';
      c.style.backgroundImage = cov ? `url("${cov}")` : '';
      c.innerHTML = cov ? '' : Icon('music');
      $('np').style.setProperty('--np-cover', cov ? `url("${cov}")` : 'none');
    }
    $('mPlay').innerHTML = Icon(s && s.status === 'playing' ? 'pause' : 'play');
    $('mPrev').disabled = !s || s.prev === false;
    $('mNext').disabled = !s || s.next === false;
    const sh = $('mShuffle'), rp = $('mRepeat');
    sh.classList.toggle('na', !s || s.shuffle == null);
    sh.classList.toggle('on', !!(s && s.shuffle));
    rp.classList.toggle('na', !s || s.repeat == null);
    rp.classList.toggle('on', !!(s && s.repeat && s.repeat !== 'none'));
    rp.innerHTML = Icon(s && s.repeat === 'track' ? 'repeatOne' : 'repeat');
    $('seek').classList.toggle('off', !s || !s.dur || !s.seek);
    $('seek').hidden = !s || !s.dur;
    tickMedia();
    const list = (S.media && S.media.sessions) || [];
    const sig = JSON.stringify(list.map(x => [x.app, x.name, x.status, s && x.app === s.app]));
    if ($('mediaSources')._sig !== sig) {
      $('mediaSources')._sig = sig;
      $('mediaSources').innerHTML = list.length > 1 ? list.map(x => `<button class="src${s && x.app === s.app ? ' on' : ''}${x.status === 'playing' ? ' playing' : ''}" data-app="${esc(x.app)}" type="button"><i></i>${esc(x.name)}</button>`).join('') : '';
      $('mediaSources').querySelectorAll('[data-app]').forEach(b => b.addEventListener('click', () => { S.mediaApp = b.dataset.app; renderMedia(); }));
    }
  }
  function tickMedia() {
    const s = currentMedia();
    if (!s || !s.dur || seekDrag) return;
    const p = mediaPos(s);
    $('seekBar').style.setProperty('--p', (p / s.dur).toFixed(4));
    $('posT').textContent = mmss(p);
    $('durT').textContent = mmss(s.dur);
  }
  function media(a, extra) {
    const s = currentMedia();
    if (s && a === 'toggle') { s.status = s.status === 'playing' ? 'paused' : 'playing'; renderMedia(); }
    send(Object.assign({ t: 'media', a, app: s ? s.app : null }, extra || {}));
    buzz();
  }
  function wireSeek() {
    const bar = $('seekBar');
    const at = e => { const r = bar.getBoundingClientRect(); return clamp((e.clientX - r.left) / r.width); };
    bar.addEventListener('pointerdown', e => {
      const s = currentMedia(); if (!s || !s.dur || !s.seek) return;
      seekDrag = { id: e.pointerId, dur: s.dur };
      bar.classList.add('drag');
      try { bar.setPointerCapture(e.pointerId); } catch (err) { /* */ }
      const k = at(e); bar.style.setProperty('--p', k); $('posT').textContent = mmss(k * s.dur);
    });
    bar.addEventListener('pointermove', e => { if (!seekDrag || seekDrag.id !== e.pointerId) return; const k = at(e); bar.style.setProperty('--p', k); $('posT').textContent = mmss(k * seekDrag.dur); });
    const end = e => {
      if (!seekDrag || seekDrag.id !== e.pointerId) return;
      const k = at(e), d = seekDrag.dur; seekDrag = null; bar.classList.remove('drag');
      const s = currentMedia(); if (s) { s.pos = k * d; if (S.media) S.media.at = serverNow(); }
      media('seek', { pos: Math.round(k * d * 10) / 10 });
    };
    bar.addEventListener('pointerup', end);
    bar.addEventListener('pointercancel', () => { seekDrag = null; bar.classList.remove('drag'); });
  }

  /* ───────── Scènes ───────── */
  const sceneIcon = i => i === 'pause' ? 'coffee' : i === 'end' ? 'flag' : (Icon.has(i) ? i : 'star');
  const sceneColor = sc => sc.color || ({ live: 'red', talk: 'aqua', coffee: 'amber', pause: 'amber', flag: 'violet', end: 'violet' })[sc.icon] || 'blue';
  function sceneSub(sc) {
    const x = sc.extra || {}, parts = [fadeLabel(sc.fade || 0)];
    if (x.live === 'start') parts.push('chrono ▶'); if (x.live === 'stop') parts.push('chrono ■');
    if (x.duck === 'on') parts.push('ducking');
    if (x.sound) parts.push('son');
    return parts.join(' · ');
  }
  function renderScenes() {
    const g = $('scenes');
    g.classList.toggle('editing', S.editScenes);
    $('scenesEdit').textContent = S.editScenes ? 'Terminé' : 'Modifier';
    $('scenesEdit').classList.toggle('on', S.editScenes);
    g.innerHTML = S.scenes.map(sc => `<button class="scene${sc.id === S.activeScene ? ' active' : ''}" type="button" data-id="${esc(sc.id)}" data-color="${esc(sceneColor(sc))}"><span class="s-ic">${Icon(sceneIcon(sc.icon))}</span><span class="s-txt"><span class="s-name">${esc(sc.name)}</span><span class="s-sub">${esc(sceneSub(sc))}</span></span></button>`).join('')
      + (S.editScenes || !S.scenes.length ? `<button class="scene add" type="button" data-add="1">${Icon('plus')}Nouvelle scène</button>` : '');
    g.querySelectorAll('.scene').forEach(b => b.addEventListener('click', () => {
      if (b.dataset.add) { openSceneEditor(null); return; }
      const sc = S.scenes.find(x => x.id === b.dataset.id); if (!sc) return;
      if (S.editScenes) { openSceneEditor(sc); return; }
      send({ t: 'scene.apply', id: sc.id }); buzz();
      setActiveScene(sc.id, true);
      toast('Scène « ' + sc.name + ' »', '', { label: 'Annuler', icon: 'undo', run: () => send({ t: 'undo' }) });
    }));
  }
  function setActiveScene(id, flash) {
    S.activeScene = id; LS.set('scene', id);
    document.querySelectorAll('#scenes .scene').forEach(b => {
      b.classList.toggle('active', b.dataset.id === id);
      if (flash && b.dataset.id === id) { b.classList.remove('flash'); void b.offsetWidth; b.classList.add('flash'); }
    });
  }

  /* ───────── Chrono et minuteur ───────── */
  const TIMERS = [[60, '1 min'], [180, '3 min'], [300, '5 min'], [600, '10 min'], [900, '15 min'], [1800, '30 min']];
  function renderClockStatic() {
    const live = !!(S.live && S.live.start);
    document.querySelector('.clock-card').classList.toggle('live', live);
    const lb = $('liveBtn');
    lb.className = 'btn sm ' + (live ? 'ghost' : 'live');
    lb.innerHTML = live ? `${Icon('stop')}Arrêter le chrono` : `${Icon('live')}Démarrer le live`;
    $('lastLive').textContent = !live && S.live && S.live.last ? 'Dernier : ' + dur(S.live.last) : '';
    const t = S.timer || {};
    $('timer').classList.toggle('idle', !t.end);
    const sig = t.end ? 'on' : 'off';
    if ($('timerChips')._sig !== sig) {
      $('timerChips')._sig = sig;
      $('timerChips').innerHTML = t.end ? `<button class="tchip stop" type="button" data-cancel="1">Annuler</button><button class="tchip" type="button" data-add="60">+1 min</button>` : TIMERS.map(([s, l]) => `<button class="tchip" type="button" data-sec="${s}">${l}</button>`).join('');
      $('timerChips').querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
        buzz();
        if (b.dataset.cancel) send({ t: 'timer.cancel' });
        else if (b.dataset.add) { const left = Math.max(0, (S.timer.end - serverNow()) / 1000); send({ t: 'timer.start', sec: Math.round(left + 60), label: S.timer.label || '' }); }
        else send({ t: 'timer.start', sec: +b.dataset.sec });
      }));
    }
    tickClock();
  }
  function tickClock() {
    const live = !!(S.live && S.live.start);
    const el = live ? serverNow() - S.live.start : 0;
    $('clockT').textContent = hms(el);
    const oa = $('onAir');
    oa.classList.toggle('live', live);
    $('onAirT').textContent = live ? hms(el) : 'Hors live';
    const t = S.timer || {};
    if (t.end) {
      const left = Math.max(0, t.end - serverNow());
      $('timerT').textContent = mmss(left / 1000);
      $('timerFill').parentNode.style.setProperty('--t', t.total ? (1 - left / t.total).toFixed(4) : 0);
    } else { $('timerT').textContent = '—'; $('timerFill').parentNode.style.setProperty('--t', 0); }
  }
  setInterval(() => { if (S.online) { tickClock(); tickMedia(); } }, 250);

  /* ───────── Mixeur ───────── */
  const mixStrips = new Map();
  const isMusic = k => S.music.includes(k);
  const isLive = k => /tiktok/.test(k);
  function sortedApps() {
    const apps = ((S.audio && S.audio.apps) || []).slice();
    const rank = a => {
      const i = S.order.indexOf(a.key);
      if (i >= 0) return i;
      if (a.sys) return 9000;
      if (isLive(a.key)) return 1000;
      if (isMusic(a.key)) return 2000;
      return a.active ? 3000 : 4000;
    };
    return apps.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'fr'));
  }
  function mediaForApp(key) {
    const list = (S.media && S.media.sessions) || [];
    const base = key.replace(/\.exe$/, '');
    return list.find(s => s.title && String(s.app).toLowerCase().replace(/\.exe$/, '').split(/[!\\/]/).pop() === base) || list.find(s => s.title && String(s.app).toLowerCase().includes(base));
  }
  function makeStrip(key, kind) {
    const el = document.createElement('div');
    el.className = 'strip' + (kind === 'out' ? ' master' : kind === 'in' ? ' micstrip' : '');
    el.innerHTML = `<div class="st-ic"></div><div class="st-name"><b></b><span></span></div><div class="st-val"></div>
      <div class="st-body"><div class="st-led"><i></i><b></b></div><div class="fader"></div></div>
      <div class="st-foot"><button class="sb mute" type="button"></button>${kind === 'app' ? `<button class="sb solo" type="button" aria-label="Solo">S</button><button class="sb more" type="button" aria-label="Options">${Icon('dots')}</button>` : ''}</div>`;
    const target = kind === 'app' ? 'app:' + key : kind;
    const meter = kind === 'in' ? () => S.lv.i : kind === 'out' ? () => S.lv.o : () => S.lv.a[key] || 0;
    el._f = makeFader(el.querySelector('.fader'), target, { meter, led: el.querySelector('.st-led'), valEl: el.querySelector('.st-val') });
    el._kind = kind; el._key = key;
    el.querySelector('.sb.mute').addEventListener('click', () => {
      buzz();
      if (kind === 'in') { const a = S.audio; if (a && a.in) setMic(!a.in.mute); return; }
      if (kind === 'out') { const o = S.audio && S.audio.out; if (!o) return; o.mute = !o.mute; renderOut(); send({ t: 'mute', target: 'out', v: o.mute }); return; }
      const cur = ((S.audio && S.audio.apps) || []).find(x => x.key === key); if (!cur) return;
      cur.mute = !cur.mute; updateAppStrip(el, cur);
      send({ t: 'mute', target: 'app:' + key, v: cur.mute });
    });
    if (kind === 'app') {
      el.querySelector('.sb.solo').addEventListener('click', () => { buzz(); send({ t: 'solo', key }); });
      el.querySelector('.sb.more').addEventListener('click', ev => appMenu(ev.currentTarget, key));
    } else {
      el.querySelector('.st-ic').innerHTML = Icon(kind === 'in' ? 'mic' : 'speaker');
    }
    return el;
  }
  function updateStrip(el, o) {
    el.querySelector('.st-name b').textContent = o.name;
    el.querySelector('.st-name span').textContent = o.sub || '';
    const m = el.querySelector('.sb.mute');
    const ic = el._kind === 'in' ? (o.mute ? 'micOff' : 'mic') : (o.mute ? 'speakerOff' : 'speaker');
    if (m._ic !== ic) { m.innerHTML = Icon(ic); m._ic = ic; }
    m.classList.toggle('on', !!o.mute);
    el.classList.toggle('muted-s', !!o.mute);
    el._f.remote(o.vol, o.mute);
  }
  function updateAppStrip(el, a) {
    const icon = S.icons[a.key];
    const ic = el.querySelector('.st-ic');
    if (icon) { if (ic._icon !== icon) { ic.style.backgroundImage = `url("${icon}")`; ic.innerHTML = ''; ic._icon = icon; } }
    else if (!ic._icon && !ic.innerHTML) ic.innerHTML = Icon(a.sys ? 'speaker' : 'grid');
    el.querySelector('.st-name b').textContent = a.name;
    const tags = [];
    if (a.ducked) tags.push(`<span class="badge duck">${Icon('duck')}Baissé</span>`);
    if (isLive(a.key)) tags.push(`<span class="badge live">${Icon('live')}Live</span>`);
    if (isMusic(a.key)) tags.push(`<span class="badge">${Icon('music')}Musique</span>`);
    const np = mediaForApp(a.key);
    let sub = tags.join('');
    if (np) sub += `<span class="np-line">${esc(np.title)}${np.artist ? ' — ' + esc(np.artist) : ''}</span>`;
    if (!sub) sub = a.active ? 'En lecture' : 'Silencieux';
    const span = el.querySelector('.st-name span');
    if (span._h !== sub) { span.innerHTML = sub; span._h = sub; }
    el.classList.toggle('quiet', !a.active);
    el.classList.toggle('silenced', !!(S.solo && S.solo !== a.key && !a.sys));
    const m = el.querySelector('.sb.mute');
    const mic = a.mute ? 'speakerOff' : 'speaker';
    if (m._ic !== mic) { m.innerHTML = Icon(mic); m._ic = mic; }
    m.classList.toggle('on', !!a.mute);
    m.setAttribute('aria-label', (a.mute ? 'Réactiver ' : 'Couper ') + a.name);
    el.querySelector('.sb.solo').classList.toggle('on', S.solo === a.key);
    el.querySelector('.sb.solo').hidden = !!a.sys;
    el.classList.toggle('muted-s', !!a.mute);
    el._f.remote(a.vol, a.mute, a.ducked);
  }
  function renderMixer() {
    const fixed = $('deskFixed');
    if (!fixed.children.length) {
      ['in', 'out'].forEach(k => { const el = makeStrip('#' + k, k); mixStrips.set('#' + k, el); fixed.appendChild(el); });
      renderMic(); renderOut();
    }
    const all = sortedApps();
    const f = S.mxFilter;
    const visible = a => !S.hidden.includes(a.key) && (f === 'all' || (f === 'active' && a.active) || (f === 'music' && isMusic(a.key)));
    const shown = all.filter(visible);
    const hid = all.filter(a => S.hidden.includes(a.key));
    const list = S.showHidden ? shown.concat(hid.filter(a => !shown.includes(a))) : shown;
    const box = $('apps');
    const keep = new Set(all.map(a => a.key));
    for (const [k, el] of mixStrips) if (k[0] !== '#' && !keep.has(k)) { dropFader(el.querySelector('.fader')); el.remove(); mixStrips.delete(k); }
    list.forEach((a, i) => {
      let el = mixStrips.get(a.key);
      if (!el) { el = makeStrip(a.key, 'app'); mixStrips.set(a.key, el); }
      updateAppStrip(el, a);
      el.style.opacity = S.hidden.includes(a.key) ? '.5' : '';
      if (box.children[i] !== el) box.insertBefore(el, box.children[i] || null);
    });
    while (box.children.length > list.length) box.lastElementChild.remove();
    const ht = $('hiddenToggle');
    ht.hidden = !hid.length;
    ht.innerHTML = `${Icon(S.showHidden ? 'eye' : 'eyeOff')}${hid.length} masquée${hid.length > 1 ? 's' : ''}`;
    ht.classList.toggle('on', S.showHidden);
    $('appsEmpty').hidden = !!list.length || !S.audio;
    document.querySelectorAll('#mxFilter button').forEach(b => b.classList.toggle('on', b.dataset.f === f));
  }

  /* ───────── Mixage rapide (Direct) ───────── */
  const qRows = new Map();
  function renderQuick() {
    const box = $('qmix');
    const apps = sortedApps().filter(a => !a.sys && !S.hidden.includes(a.key));
    const pick = apps.filter(a => isLive(a.key) || isMusic(a.key)).concat(apps.filter(a => a.active && !isLive(a.key) && !isMusic(a.key))).slice(0, 4);
    const keep = new Set(pick.map(a => a.key));
    for (const [k, el] of qRows) if (!keep.has(k)) { dropFader(el.querySelector('.fader')); el.remove(); qRows.delete(k); }
    pick.forEach((a, i) => {
      let el = qRows.get(a.key);
      if (!el) {
        el = document.createElement('div');
        el.className = 'qrow';
        el.innerHTML = `<div class="q-ic"></div><div class="q-main"><div class="q-name"><b></b><span></span></div><div class="fader"></div></div><button class="sb mute" type="button"></button>`;
        el._f = makeFader(el.querySelector('.fader'), 'app:' + a.key, { meter: () => S.lv.a[a.key] || 0 });
        el.querySelector('.sb.mute').addEventListener('click', () => {
          const cur = ((S.audio && S.audio.apps) || []).find(x => x.key === a.key); if (!cur) return;
          cur.mute = !cur.mute; buzz(); renderQuick(); renderMixer();
          send({ t: 'mute', target: 'app:' + a.key, v: cur.mute });
        });
        qRows.set(a.key, el);
      }
      const icon = S.icons[a.key], ic = el.querySelector('.q-ic');
      if (icon) { if (ic._icon !== icon) { ic.style.backgroundImage = `url("${icon}")`; ic.innerHTML = ''; ic._icon = icon; } }
      else if (!ic._icon && !ic.innerHTML) ic.innerHTML = Icon('grid');
      el.querySelector('.q-name b').textContent = a.name;
      const np = mediaForApp(a.key);
      el.querySelector('.q-name span').textContent = a.ducked ? 'Baissé (ducking)' : np ? np.title : isLive(a.key) ? 'Retour du live' : isMusic(a.key) ? 'Musique' : '';
      const m = el.querySelector('.sb.mute'), mic = a.mute ? 'speakerOff' : 'speaker';
      if (m._ic !== mic) { m.innerHTML = Icon(mic); m._ic = mic; }
      m.classList.toggle('on', !!a.mute);
      el._f.remote(a.vol, a.mute, a.ducked);
      if (box.children[i] !== el) box.insertBefore(el, box.children[i] || null);
    });
    while (box.children.length > pick.length) box.lastElementChild.remove();
    if (!pick.length && !box._empty) { box.innerHTML = '<div class="pins-empty">Aucune appli audio active</div>'; box._empty = true; }
    else if (pick.length && box._empty) { box._empty = false; const e = box.querySelector('.pins-empty'); if (e) e.remove(); }
  }

  /* ───────── Menu contextuel ───────── */
  let menuEl = null;
  function closeMenu() { if (menuEl) { menuEl.remove(); menuEl = null; } }
  function showMenu(anchor, items) {
    closeMenu();
    const m = document.createElement('div');
    m.className = 'menu';
    m.innerHTML = items.map((it, i) => it.sep ? '<div class="m-sep"></div>' : it.head ? `<div class="m-h">${esc(it.head)}</div>` : `<button type="button" data-i="${i}">${Icon(it.icon)}${esc(it.label)}</button>`).join('');
    document.body.appendChild(m);
    const r = anchor.getBoundingClientRect();
    const w = m.offsetWidth, h = m.offsetHeight;
    m.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w)) + 'px';
    m.style.top = (r.bottom + h + 8 > window.innerHeight ? Math.max(8, r.top - h - 6) : r.bottom + 6) + 'px';
    m.querySelectorAll('button').forEach(b => b.addEventListener('click', () => { closeMenu(); items[+b.dataset.i].run(); }));
    setTimeout(() => document.addEventListener('pointerdown', function off(e) { if (!m.contains(e.target)) { closeMenu(); document.removeEventListener('pointerdown', off, true); } }, true), 0);
    menuEl = m;
  }
  function appMenu(anchor, key) {
    const hidden = S.hidden.includes(key);
    const order = sortedApps().map(a => a.key);
    const a = ((S.audio && S.audio.apps) || []).find(x => x.key === key);
    showMenu(anchor, [
      { head: a ? a.name : key },
      { icon: 'solo', label: S.solo === key ? 'Quitter le solo' : 'Écouter seulement cette appli', run: () => send({ t: 'solo', key }) },
      { icon: 'music', label: isMusic(key) ? 'Ne plus traiter comme musique' : 'Traiter comme musique', run: () => send({ t: 'music.toggle', key }) },
      { icon: 'chevron', label: 'Placer en premier', run: () => send({ t: 'app.order', order: [key].concat(order.filter(k => k !== key)) }) },
      { icon: hidden ? 'eye' : 'eyeOff', label: hidden ? 'Afficher' : 'Masquer', run: () => send({ t: 'app.hide', key, hidden: !hidden }) },
    ]);
  }

  /* ───────── Deck : sons, actions, favoris ───────── */
  const padHtml = (o) => `<button class="pad${o.cls ? ' ' + o.cls : ''}" type="button" data-color="${esc(o.color || 'aqua')}" ${o.attrs || ''}>
      <span class="p-ic">${Icon(Icon.has(o.icon) ? o.icon : 'star')}</span>
      <span class="eq"><i></i><i></i><i></i><i></i></span>
      <span class="p-corner">${o.corner || ''}</span>
      <span style="width:100%"><span class="p-name">${esc(o.name)}</span>${o.sub ? `<span class="p-sub">${o.sub}</span>` : ''}</span></button>`;
  const prettyAccel = a => String(a || '').split('+').map(k => ({ CommandOrControl: 'Ctrl', Control: 'Ctrl', Super: 'Win', Shift: 'Maj', Space: 'Espace', Up: '↑', Down: '↓', Left: '←', Right: '→' }[k] || k)).join(' + ');
  function soundPad(s, mini) {
    const pinned = S.pins.includes('sound:' + s.id);
    const corner = (pinned ? Icon('pin', 'pinned') : '') + (s.loop ? Icon('loop') : '');
    const sub = [s.builtin ? 'Intégré' : 'Fichier', s.loop ? 'boucle' : '', s.hotkey ? prettyAccel(s.hotkey) : ''].filter(Boolean).join(' · ');
    return padHtml({ cls: (S.playing.includes(s.id) ? 'playing' : '') + (mini ? '' : ''), color: s.color, icon: s.icon, name: s.name, sub: esc(sub), corner, attrs: `data-sound="${esc(s.id)}"` });
  }
  function macroPad(m) {
    const pinned = S.pins.includes('macro:' + m.id);
    const n = (m.steps || []).length;
    const sub = [n + ' étape' + (n > 1 ? 's' : ''), m.hotkey ? prettyAccel(m.hotkey) : ''].filter(Boolean).join(' · ');
    return padHtml({ cls: 'macro' + (S.running.has(m.id) ? ' running' : ''), color: m.color || 'blue', icon: m.icon || 'bolt', name: m.name, sub: esc(sub), corner: pinned ? Icon('pin', 'pinned') : '', attrs: `data-macro="${esc(m.id)}"` });
  }
  function firePad(b) { b.classList.remove('fire'); void b.offsetWidth; b.classList.add('fire'); }
  function wirePads(root) {
    root.querySelectorAll('[data-sound]').forEach(b => b.addEventListener('click', () => {
      const s = S.sounds.find(x => x.id === b.dataset.sound); if (!s) return;
      if (S.editDeck && root.id !== 'pins') { openSoundEditor(s); return; }
      buzz(); firePad(b);
      if (S.playing.includes(s.id) && !s.loop) send({ t: 'sound.stop', id: s.id }); else send({ t: 'sound.play', id: s.id });
    }));
    root.querySelectorAll('[data-macro]').forEach(b => b.addEventListener('click', () => {
      const m = S.macros.find(x => x.id === b.dataset.macro); if (!m) return;
      if (S.editDeck && root.id !== 'pins') { openMacroEditor(m); return; }
      buzz(); firePad(b);
      send({ t: 'macro.run', id: m.id });
    }));
    root.querySelectorAll('[data-sound], [data-macro]').forEach(b => b.addEventListener('contextmenu', e => {
      e.preventDefault();
      const s = b.dataset.sound ? S.sounds.find(x => x.id === b.dataset.sound) : null;
      const m = b.dataset.macro ? S.macros.find(x => x.id === b.dataset.macro) : null;
      if (s) openSoundEditor(s); else if (m) openMacroEditor(m);
    }));
  }
  function renderDeck() {
    const sigS = JSON.stringify([S.sounds, S.pins, S.editDeck]);
    const pads = $('pads');
    pads.classList.toggle('editing', S.editDeck);
    if (pads._sig !== sigS) {
      pads._sig = sigS;
      pads.innerHTML = S.sounds.map(s => soundPad(s)).join('') + `<button class="pad add" type="button" data-addsound="1">${Icon('plus')}Ajouter</button>`;
      wirePads(pads);
      pads.querySelector('[data-addsound]').addEventListener('click', ev => addSoundMenu(ev.currentTarget));
    }
    const sigM = JSON.stringify([S.macros, S.pins, S.editDeck]);
    const mc = $('macros');
    mc.classList.toggle('editing', S.editDeck);
    if (mc._sig !== sigM) {
      mc._sig = sigM;
      mc.innerHTML = S.macros.map(macroPad).join('') + `<button class="pad add" type="button" data-addmacro="1">${Icon('plus')}Nouvelle action</button>`;
      wirePads(mc);
      mc.querySelector('[data-addmacro]').addEventListener('click', () => openMacroEditor(null));
    }
    const sigP = JSON.stringify([S.pins, S.sounds.map(s => [s.id, s.name, s.icon, s.color]), S.macros.map(m => [m.id, m.name, m.icon, m.color])]);
    const pins = $('pins');
    if (pins._sig !== sigP) {
      pins._sig = sigP;
      const html = S.pins.map(p => {
        const [k, id] = [p.slice(0, p.indexOf(':')), p.slice(p.indexOf(':') + 1)];
        if (k === 'sound') { const s = S.sounds.find(x => x.id === id); return s ? soundPad(s, true) : ''; }
        const m = S.macros.find(x => x.id === id); return m ? macroPad(m) : '';
      }).join('');
      pins.innerHTML = html || `<div class="pins-empty">Épingle des sons ou des actions depuis le Deck</div>`;
      wirePads(pins);
    }
    syncPlaying();
    document.querySelectorAll('#deckSeg button').forEach(b => b.classList.toggle('on', b.dataset.d === S.deckTab));
    $('deckSounds').hidden = S.deckTab !== 'sounds';
    $('deckMacros').hidden = S.deckTab !== 'macros';
    $('deckEdit').textContent = S.editDeck ? 'Terminé' : 'Modifier';
    $('deckEdit').classList.toggle('on', S.editDeck);
    $('deckAdd').innerHTML = `${Icon('plus')}${S.deckTab === 'sounds' ? 'Son' : 'Action'}`;
    if (fSb) fSb.remote(S.soundVol, false);
  }
  function syncPlaying() {
    document.querySelectorAll('[data-sound]').forEach(b => b.classList.toggle('playing', S.playing.includes(b.dataset.sound)));
    document.querySelectorAll('[data-macro]').forEach(b => b.classList.toggle('running', S.running.has(b.dataset.macro)));
    $('stopAll').disabled = !S.playing.length;
  }
  function addSoundMenu(anchor) {
    const have = new Set(S.sounds.filter(s => s.builtin).map(s => s.builtin));
    const items = [{ icon: 'upload', label: 'Importer un fichier audio', run: pickSoundFile }, { sep: 1 }, { head: 'Sons intégrés' }];
    S.builtins.forEach(b => items.push({ icon: b.icon, label: b.name + (have.has(b.kind) ? ' (déjà là)' : ''), run: () => { send({ t: 'sound.add', kind: b.kind }); toast(b.name + ' ajouté'); } }));
    showMenu(anchor, items);
  }
  function pickSoundFile() {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'audio/*,.mp3,.wav,.ogg,.m4a,.flac,.opus,.aac,.webm';
    inp.addEventListener('change', () => { const f = inp.files && inp.files[0]; if (f) uploadSound(f); });
    inp.click();
  }
  async function uploadSound(file) {
    if (file.size > 15 * 1024 * 1024) { toast('Fichier trop lourd (15 Mo max)', 'error'); return; }
    if (S.mode === 'demo') { demo.send({ t: 'sound.upload', name: file.name.replace(/\.[^.]+$/, '') }); toast('Son importé'); return; }
    const t = Link.target;
    if (!t || !t.token) { toast('Connexion requise', 'error'); return; }
    toast('Envoi de « ' + file.name + ' »…');
    try {
      const r = await fetch(`http://${t.host}/api/sounds?name=${encodeURIComponent(file.name)}`, { method: 'POST', headers: { 'X-Onda-Token': t.token, 'Content-Type': file.type || 'application/octet-stream' }, body: file });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) throw new Error(j.error || 'Envoi impossible');
      toast('Son importé'); buzz();
    } catch (e) { toast(e.message || 'Envoi impossible', 'error'); }
  }

  /* ───────── Feuilles ───────── */
  function openSheet(html, name) {
    closeMenu();
    const sh = $('sheet');
    sh.querySelectorAll('.fader').forEach(dropFader);
    sh.innerHTML = '<div class="grab"></div>' + html;
    sh.hidden = false; $('scrim').hidden = false;
    S.sheet = name;
    sh.scrollTop = 0;
    sh.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', closeSheet));
    return sh;
  }
  function closeSheet() {
    const sh = $('sheet');
    sh.querySelectorAll('.fader').forEach(dropFader);
    sh.hidden = true; $('scrim').hidden = true; sh.innerHTML = ''; S.sheet = null;
    stopKeyCapture();
  }
  const head = title => `<div class="sheet-head"><h3>${esc(title)}</h3><button class="icon-btn" type="button" data-close aria-label="Fermer">${Icon('x')}</button></div>`;
  const item = (o) => `<${o.tag || 'button'} class="item${o.cls ? ' ' + o.cls : ''}" ${o.tag === 'div' ? '' : 'type="button"'} ${o.attrs || ''}>${o.icon ? Icon(o.icon) : ''}<span class="grow"><b>${esc(o.title)}</b>${o.sub ? `<span>${esc(o.sub)}</span>` : ''}</span>${o.right || ''}</${o.tag || 'button'}>`;
  const sw = (id, on, title, sub, icon) => item({ icon, title, sub, attrs: `id="${id}" role="switch" aria-checked="${!!on}"`, right: '<span class="switch"></span>' });
  const colorsPick = (id, cur) => `<div class="colors-pick" id="${id}">${COLORS.map(c => `<button type="button" data-color="${c}" data-c="${c}" class="${c === cur ? 'on' : ''}" aria-label="${c}"></button>`).join('')}</div>`;
  const iconsPick = (id, list, cur) => `<div class="icons-pick" id="${id}">${list.map(i => `<button type="button" data-i="${i}" class="${cur === i ? 'on' : ''}">${Icon(i)}</button>`).join('')}</div>`;
  function wirePick(sh, id, attr, cb) { sh.querySelectorAll(`#${id} button`).forEach(b => b.addEventListener('click', () => { sh.querySelectorAll(`#${id} button`).forEach(x => x.classList.toggle('on', x === b)); cb(b.dataset[attr]); })); }
  function wireSwitch(el, cb) { if (el) el.addEventListener('click', () => { const v = el.getAttribute('aria-checked') !== 'true'; el.setAttribute('aria-checked', String(v)); cb(v); }); }

  // Saisie d'un raccourci clavier global (PC seulement)
  let keyCap = null;
  function stopKeyCapture() { if (keyCap) { window.removeEventListener('keydown', keyCap, true); keyCap = null; } }
  function captureAccel(btn, done) {
    stopKeyCapture();
    const prev = btn.innerHTML;
    btn.innerHTML = 'Appuie sur les touches…';
    btn.classList.add('on');
    keyCap = e => {
      e.preventDefault(); e.stopPropagation();
      if (e.key === 'Escape') { btn.innerHTML = prev; btn.classList.remove('on'); stopKeyCapture(); return; }
      if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return;
      const code = e.code || '';
      const key = /^Key([A-Z])$/.test(code) ? code.slice(3) : /^Digit(\d)$/.test(code) ? code.slice(5) : /^Numpad(\d)$/.test(code) ? 'num' + code.slice(6) : /^F\d+$/.test(code) ? code
        : ({ ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down', Space: 'Space', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', Insert: 'Insert', Delete: 'Delete', Pause: 'Pause', ScrollLock: 'Scrolllock' })[code];
      if (!key) return;
      const mods = [];
      if (e.ctrlKey) mods.push('Ctrl'); if (e.altKey) mods.push('Alt'); if (e.shiftKey) mods.push('Shift'); if (e.metaKey) mods.push('Super');
      if (!mods.length && !/^F\d+$|^num|^Pause$|^Scrolllock$/.test(key)) { btn.innerHTML = 'Ajoute Ctrl, Alt ou Maj'; return; }
      stopKeyCapture();
      btn.classList.remove('on');
      done(mods.concat(key).join('+'));
    };
    window.addEventListener('keydown', keyCap, true);
  }
  const hotkeyField = (id, cur) => S.local && Platform.desktop ? `<div class="field"><label>Touche du PC</label><div style="display:flex;gap:8px;align-items:center"><button class="mini" id="${id}" type="button">${cur ? esc(prettyAccel(cur)) : 'Définir'}</button>${cur ? `<button class="x" id="${id}X" type="button" aria-label="Retirer">${Icon('x')}</button>` : ''}</div></div>` : '';
  function wireHotkey(sh, id, d) {
    const b = sh.querySelector('#' + id); if (!b) return;
    b.addEventListener('click', () => captureAccel(b, acc => { d.hotkey = acc; b.textContent = prettyAccel(acc); }));
    const x = sh.querySelector('#' + id + 'X'); if (x) x.addEventListener('click', () => { d.hotkey = ''; b.textContent = 'Définir'; x.remove(); });
  }

  // Éditeur de scène
  function openSceneEditor(sc) {
    const d = sc ? JSON.parse(JSON.stringify(sc)) : { id: null, name: '', icon: 'star', color: 'blue', fade: 800, items: {}, extra: {} };
    d.items = d.items || {}; d.extra = d.extra || {}; d.color = d.color || sceneColor(d); d.icon = sceneIcon(d.icon);
    const a = S.audio || {};
    const appName = k => { const x = (a.apps || []).find(z => z.key === k); return x ? x.name : k.replace(/\.exe$/, ''); };
    const label = t => t === 'in' ? 'Micro' : t === 'out' ? 'Volume général' : t === 'music' ? 'Musique (toutes les applis musique)' : appName(t.slice(4));
    const get = t => t === 'in' || t === 'out' || t === 'music' ? d.items[t] : (d.items.apps || {})[t.slice(4)];
    const set = (t, v) => {
      if (t === 'in' || t === 'out' || t === 'music') { if (v) d.items[t] = v; else delete d.items[t]; return; }
      d.items.apps = d.items.apps || {};
      if (v) d.items.apps[t.slice(4)] = v; else delete d.items.apps[t.slice(4)];
    };
    const targets = () => ['in', 'out', 'music'].filter(t => d.items[t]).concat(Object.keys(d.items.apps || {}).map(k => 'app:' + k));
    const FADES = [[0, 'Instantané'], [500, '0,5 s'], [1000, '1 s'], [2000, '2 s'], [4000, '4 s'], [8000, '8 s']];
    const opt = (key, val, lbl) => `<button type="button" class="chip${d.extra[key] === val || (!d.extra[key] && !val) ? ' on' : ''}" data-k="${key}" data-v="${val}">${lbl}</button>`;
    const sh = openSheet(`${head(sc ? 'Modifier la scène' : 'Nouvelle scène')}
      <div class="field"><label for="scName">Nom</label><input class="input" id="scName" maxlength="32" value="${esc(d.name)}" placeholder="Moment musique"></div>
      <div class="field"><label>Couleur</label>${colorsPick('scColors', d.color)}</div>
      <div class="field"><label>Icône</label>${iconsPick('scIcons', SCENE_ICONS, d.icon)}</div>
      <div class="field"><label>Transition</label><div class="chips" id="scFade">${FADES.map(([ms, l]) => `<button type="button" class="chip${(d.fade || 0) === ms ? ' on' : ''}" data-ms="${ms}">${l}</button>`).join('')}</div></div>
      <div class="sec"><div class="sec-h"><h2>Volumes</h2><button class="link-btn" id="scAdd" type="button">+ Ajouter</button></div><div class="list" id="scItems"></div>
      <button class="btn ghost sm" id="scCapture" type="button" style="margin-top:10px">${Icon('refresh')}Reprendre l’état actuel du PC</button></div>
      <div class="sec"><h2>En plus</h2>
        <div class="field"><label>Chrono du live</label><div class="chips" data-x="live">${opt('live', '', 'Rien')}${opt('live', 'start', 'Démarrer')}${opt('live', 'stop', 'Arrêter')}</div></div>
        <div class="field"><label>Musique</label><div class="chips" data-x="media">${opt('media', '', 'Rien')}${opt('media', 'play', 'Lecture')}${opt('media', 'pause', 'Pause')}</div></div>
        <div class="field"><label>Ducking</label><div class="chips" data-x="duck">${opt('duck', '', 'Inchangé')}${opt('duck', 'on', 'Activer')}${opt('duck', 'off', 'Désactiver')}</div></div>
        <div class="field"><label for="scSound">Son à jouer</label><select class="input" id="scSound"><option value="">Aucun</option>${S.sounds.map(s => `<option value="${esc(s.id)}"${d.extra.sound === s.id ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}</select></div>
      </div>
      ${hotkeyField('scKey', d.hotkey)}
      <div class="btn-row">${sc ? `<button class="btn danger" id="scDel" type="button" style="width:auto">${Icon('trash')}</button>` : ''}<button class="btn primary" id="scSave" type="button">Enregistrer</button></div>`, 'scene');
    function rows() {
      const box = sh.querySelector('#scItems');
      box.querySelectorAll('.fader').forEach(dropFader);
      const list = targets();
      if (!list.length) { box.innerHTML = item({ tag: 'div', title: 'Aucun volume', sub: 'Ajoute le micro, la musique ou une appli' }); return; }
      box.innerHTML = list.map(t => {
        const v = get(t), muteOn = t === 'in' ? 'Ouvert' : 'Actif';
        return `<div class="sc-item" data-t="${esc(t)}"><b>${esc(label(t))}</b>
          <span class="tri"><button type="button" data-m="keep" class="${v.mute == null ? 'on' : ''}">Inchangé</button><button type="button" data-m="off" class="${v.mute === true ? 'on m' : ''}">Coupé</button><button type="button" data-m="on" class="${v.mute === false ? 'on u' : ''}">${muteOn}</button></span>
          <button class="x" type="button" data-rm aria-label="Retirer">${Icon('x')}</button>
          <div class="fader${v.v == null ? ' off' : ''}"></div></div>`;
      }).join('');
      box.querySelectorAll('.sc-item').forEach(row => {
        const t = row.dataset.t, v = get(t);
        const f = makeFader(row.querySelector('.fader'), t, { onChange: nv => { v.v = nv; row.querySelector('.fader').classList.remove('off'); } });
        f.v = v.v == null ? 0.5 : v.v; f.render();
        row.querySelector('.fader').addEventListener('dblclick', () => { delete v.v; row.querySelector('.fader').classList.add('off'); });
        row.querySelectorAll('[data-m]').forEach(b => b.addEventListener('click', () => {
          if (b.dataset.m === 'keep') delete v.mute; else v.mute = b.dataset.m === 'off';
          if (v.mute == null && v.v == null) v.v = f.v;
          rows();
        }));
        row.querySelector('[data-rm]').addEventListener('click', () => { set(t, null); rows(); });
      });
    }
    rows();
    wirePick(sh, 'scColors', 'c', c => { d.color = c; });
    wirePick(sh, 'scIcons', 'i', i => { d.icon = i; });
    sh.querySelectorAll('#scFade .chip').forEach(b => b.addEventListener('click', () => { d.fade = +b.dataset.ms; sh.querySelectorAll('#scFade .chip').forEach(x => x.classList.toggle('on', x === b)); }));
    sh.querySelectorAll('[data-x] .chip').forEach(b => b.addEventListener('click', () => {
      if (b.dataset.v) d.extra[b.dataset.k] = b.dataset.v; else delete d.extra[b.dataset.k];
      b.parentNode.querySelectorAll('.chip').forEach(x => x.classList.toggle('on', x === b));
    }));
    sh.querySelector('#scAdd').addEventListener('click', ev => {
      const used = new Set(targets());
      const opts = [['in', 'Micro', 'mic'], ['out', 'Volume général', 'speaker'], ['music', 'Musique', 'music']]
        .concat((a.apps || []).filter(x => !x.sys).map(x => ['app:' + x.key, x.name, 'grid']))
        .filter(o => !used.has(o[0]));
      if (!opts.length) { toast('Tout est déjà dans la scène'); return; }
      showMenu(ev.currentTarget, opts.map(([t, l, ic]) => ({ icon: ic, label: l, run: () => {
        const cur = t === 'in' ? a.in : t === 'out' ? a.out : t === 'music' ? null : (a.apps || []).find(x => 'app:' + x.key === t);
        set(t, t === 'in' ? { mute: cur ? cur.mute : false } : { v: cur ? cur.vol : 0.5 });
        rows();
      } })));
    });
    sh.querySelector('#scCapture').addEventListener('click', () => {
      d.items = {};
      if (a.in) d.items.in = { v: a.in.vol, mute: a.in.mute };
      if (a.out) d.items.out = { v: a.out.vol, mute: a.out.mute };
      d.items.apps = {};
      (a.apps || []).filter(x => !x.sys && !S.hidden.includes(x.key)).forEach(x => { d.items.apps[x.key] = { v: x.vol, mute: x.mute }; });
      rows(); toast('État actuel repris');
    });
    wireHotkey(sh, 'scKey', d);
    sh.querySelector('#scSound').addEventListener('change', e => { if (e.target.value) d.extra.sound = e.target.value; else delete d.extra.sound; });
    sh.querySelector('#scSave').addEventListener('click', () => {
      d.name = sh.querySelector('#scName').value.trim() || 'Scène';
      send({ t: 'scene.save', scene: { id: d.id, name: d.name, icon: d.icon, color: d.color, fade: d.fade, items: d.items, extra: d.extra, hotkey: d.hotkey == null ? undefined : d.hotkey } });
      closeSheet(); toast('Scène enregistrée');
    });
    const del = sh.querySelector('#scDel');
    if (del) del.addEventListener('click', () => { if (!confirm('Supprimer la scène « ' + d.name + ' » ?')) return; send({ t: 'scene.delete', id: d.id }); closeSheet(); toast('Scène supprimée'); });
  }

  // Éditeur de son
  function openSoundEditor(s) {
    const d = JSON.parse(JSON.stringify(s));
    const pinned = S.pins.includes('sound:' + s.id);
    const sh = openSheet(`${head('Son')}
      <div class="field"><label for="sName">Nom</label><input class="input" id="sName" maxlength="32" value="${esc(d.name)}"></div>
      <div class="field"><label>Couleur</label>${colorsPick('sColors', d.color)}</div>
      <div class="field"><label>Icône</label>${iconsPick('sIcons', PAD_ICONS, d.icon)}</div>
      <div class="field"><label>Volume du son</label><div class="fader" id="sVol"></div></div>
      <div class="sec"><div class="list">${sw('sLoop', d.loop, 'Jouer en boucle', 'Un nouvel appui l’arrête', 'loop')}${sw('sPin', pinned, 'Épingler sur Direct', '', 'pin')}</div></div>
      ${hotkeyField('sKey', d.hotkey)}
      <div class="btn-row"><button class="btn danger" id="sDel" type="button" style="width:auto">${Icon('trash')}</button><button class="btn ghost" id="sTest" type="button" style="width:auto">${Icon('play')}</button><button class="btn primary" id="sSave" type="button">Enregistrer</button></div>`, 'sound');
    wirePick(sh, 'sColors', 'c', c => { d.color = c; });
    wirePick(sh, 'sIcons', 'i', i => { d.icon = i; });
    const f = makeFader(sh.querySelector('#sVol'), null, { onChange: v => { d.vol = v; } });
    f.v = d.vol == null ? 1 : d.vol; f.render();
    let pin = pinned;
    wireSwitch(sh.querySelector('#sLoop'), v => { d.loop = v; });
    wireSwitch(sh.querySelector('#sPin'), v => { pin = v; });
    wireHotkey(sh, 'sKey', d);
    sh.querySelector('#sTest').addEventListener('click', () => send({ t: 'sound.play', id: d.id }));
    sh.querySelector('#sSave').addEventListener('click', () => {
      d.name = sh.querySelector('#sName').value.trim() || d.name;
      send({ t: 'sound.save', sound: { id: d.id, name: d.name, icon: d.icon, color: d.color, vol: d.vol, loop: d.loop, hotkey: S.local ? (d.hotkey || '') : undefined } });
      if (pin !== pinned) send({ t: 'pin.toggle', pin: 'sound:' + d.id });
      closeSheet(); toast('Son enregistré');
    });
    sh.querySelector('#sDel').addEventListener('click', () => { if (!confirm('Supprimer « ' + d.name + ' » ?')) return; send({ t: 'sound.delete', id: d.id }); closeSheet(); toast('Son supprimé'); });
  }

  // Éditeur d'action (macro)
  const KEY_NAMES = /^(ctrl|control|shift|alt|win|space|enter|tab|esc|escape|backspace|up|down|left|right|home|end|pageup|pagedown|insert|delete|playpause|next|prev|stop|volumeup|volumedown|volumemute|printscreen|pause|scrolllock|num[0-9*+\-./]|[a-z0-9]|f([1-9]|1[0-9]|2[0-4]))$/;
  const validCombo = c => { const p = String(c || '').toLowerCase().replace(/\s/g, '').split('+').filter(Boolean); return p.length > 0 && p.length <= 5 && p.every(k => KEY_NAMES.test(k)); };
  const STEP_DEFS = [
    ['keys', 'Touches clavier', 'keyboard', () => ({ combo: '' })],
    ['scene', 'Appliquer une scène', 'layers', () => ({ id: (S.scenes[0] || {}).id || '' })],
    ['sound', 'Jouer un son', 'music', () => ({ id: (S.sounds[0] || {}).id || '' })],
    ['mic', 'Micro', 'mic', () => ({ v: 'off' })],
    ['vol', 'Régler un volume', 'sliders', () => ({ target: 'music', v: 0.3, ms: 800 })],
    ['media', 'Lecture musique', 'play', () => ({ a: 'toggle' })],
    ['tts', 'Faire parler le PC', 'speak', () => ({ text: '' })],
    ['live', 'Chrono du live', 'clock', () => ({ a: 'toggle' })],
    ['duck', 'Ducking', 'duck', () => ({ v: 'toggle' })],
    ['panic', 'Coupure d’urgence', 'shield', () => ({ v: 'on' })],
    ['stopSounds', 'Arrêter les sons', 'stop', () => ({})],
    ['wait', 'Attendre', 'timer', () => ({ ms: 1000 })],
  ];
  const stepDef = t => STEP_DEFS.find(x => x[0] === t) || STEP_DEFS[0];
  function openMacroEditor(mc) {
    const d = mc ? JSON.parse(JSON.stringify(mc)) : { id: null, name: '', icon: 'bolt', color: 'blue', steps: [] };
    const pinned = mc ? S.pins.includes('macro:' + mc.id) : false;
    let pin = pinned;
    const sh = openSheet(`${head(mc ? 'Modifier l’action' : 'Nouvelle action')}
      <div class="field"><label for="mName">Nom</label><input class="input" id="mName" maxlength="32" value="${esc(d.name)}" placeholder="Intro du live"></div>
      <div class="field"><label>Couleur</label>${colorsPick('mColors', d.color || 'blue')}</div>
      <div class="field"><label>Icône</label>${iconsPick('mIcons', PAD_ICONS.concat(['layers', 'shield', 'duck', 'speak']), d.icon || 'bolt')}</div>
      <div class="sec"><div class="sec-h"><h2>Étapes</h2><button class="link-btn" id="mAdd" type="button">+ Ajouter</button></div><div class="list" id="mSteps"></div></div>
      <div class="sec"><div class="list">${sw('mPin', pinned, 'Épingler sur Direct', '', 'pin')}</div></div>
      ${hotkeyField('mKey', d.hotkey)}
      <div class="btn-row">${mc ? `<button class="btn danger" id="mDel" type="button" style="width:auto">${Icon('trash')}</button>` : ''}<button class="btn primary" id="mSave" type="button">Enregistrer</button></div>`, 'macro');
    const chipsHtml = (k, cur, list) => `<div class="chips">${list.map(([v, l]) => `<button type="button" class="chip${cur === v ? ' on' : ''}" data-f="${k}" data-v="${esc(v)}">${esc(l)}</button>`).join('')}</div>`;
    function stepBody(s, i) {
      switch (s.t) {
        case 'keys': return `<input class="input" data-f="combo" value="${esc(s.combo || '')}" placeholder="ctrl+alt+1" autocapitalize="off" autocomplete="off" spellcheck="false">`;
        case 'scene': return `<select class="input" data-f="id">${S.scenes.map(x => `<option value="${esc(x.id)}"${x.id === s.id ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select>`;
        case 'sound': return `<select class="input" data-f="id">${S.sounds.map(x => `<option value="${esc(x.id)}"${x.id === s.id ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select>`;
        case 'mic': return chipsHtml('v', s.v, [['off', 'Couper'], ['on', 'Ouvrir'], ['toggle', 'Basculer']]);
        case 'panic': case 'duck': return chipsHtml('v', s.v, [['on', 'Activer'], ['off', 'Désactiver'], ['toggle', 'Basculer']]);
        case 'media': return chipsHtml('a', s.a, [['toggle', 'Lecture/pause'], ['play', 'Lecture'], ['pause', 'Pause'], ['next', 'Suivant'], ['prev', 'Précédent']]);
        case 'live': return chipsHtml('a', s.a, [['start', 'Démarrer'], ['stop', 'Arrêter'], ['toggle', 'Basculer']]);
        case 'tts': return `<input class="input" data-f="text" value="${esc(s.text || '')}" maxlength="300" placeholder="Bienvenue dans le live !">`;
        case 'wait': return chipsHtml('ms', String(s.ms), [['250', '0,25 s'], ['500', '0,5 s'], ['1000', '1 s'], ['2000', '2 s'], ['5000', '5 s'], ['10000', '10 s']]);
        case 'vol': {
          const a = S.audio || {};
          const targets = [['music', 'Musique'], ['out', 'Volume général'], ['in', 'Micro']].concat((a.apps || []).filter(x => !x.sys).map(x => ['app:' + x.key, x.name]));
          return `<select class="input" data-f="target">${targets.map(([v, l]) => `<option value="${esc(v)}"${s.target === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select><div class="fader" data-vol="${i}" style="height:40px"></div>`;
        }
        default: return '';
      }
    }
    function steps() {
      const box = sh.querySelector('#mSteps');
      box.querySelectorAll('.fader').forEach(dropFader);
      if (!d.steps.length) { box.innerHTML = item({ tag: 'div', title: 'Aucune étape', sub: 'Touches, scène, son, micro, voix, attente…' }); return; }
      box.innerHTML = d.steps.map((s, i) => `<div class="step" data-i="${i}"><span class="st-n">${i + 1}</span><div class="st-b"><b>${esc(stepDef(s.t)[1])}</b>${stepBody(s, i)}</div>
        <div class="moves"><button class="x" type="button" data-up aria-label="Monter">${Icon('chevron').replace('<svg', '<svg style="transform:rotate(-90deg)"')}</button><button class="x" type="button" data-down aria-label="Descendre">${Icon('chevron').replace('<svg', '<svg style="transform:rotate(90deg)"')}</button></div>
        <button class="x" type="button" data-rm aria-label="Retirer">${Icon('x')}</button></div>`).join('');
      box.querySelectorAll('.step').forEach(row => {
        const i = +row.dataset.i, s = d.steps[i];
        row.querySelectorAll('input[data-f], select[data-f]').forEach(inp => inp.addEventListener('input', () => { s[inp.dataset.f] = inp.value; }));
        row.querySelectorAll('select[data-f]').forEach(inp => inp.addEventListener('change', () => { s[inp.dataset.f] = inp.value; }));
        row.querySelectorAll('.chip[data-f]').forEach(b => b.addEventListener('click', () => { s[b.dataset.f] = b.dataset.f === 'ms' ? +b.dataset.v : b.dataset.v; b.parentNode.querySelectorAll('.chip').forEach(x => x.classList.toggle('on', x === b)); }));
        const fv = row.querySelector('[data-vol]');
        if (fv) { const f = makeFader(fv, null, { onChange: v => { s.v = v; } }); f.v = s.v == null ? 0.3 : s.v; f.render(); }
        row.querySelector('[data-rm]').addEventListener('click', () => { d.steps.splice(i, 1); steps(); });
        row.querySelector('[data-up]').addEventListener('click', () => { if (i > 0) { d.steps.splice(i - 1, 0, d.steps.splice(i, 1)[0]); steps(); } });
        row.querySelector('[data-down]').addEventListener('click', () => { if (i < d.steps.length - 1) { d.steps.splice(i + 1, 0, d.steps.splice(i, 1)[0]); steps(); } });
      });
    }
    steps();
    wirePick(sh, 'mColors', 'c', c => { d.color = c; });
    wirePick(sh, 'mIcons', 'i', i => { d.icon = i; });
    wireSwitch(sh.querySelector('#mPin'), v => { pin = v; });
    wireHotkey(sh, 'mKey', d);
    sh.querySelector('#mAdd').addEventListener('click', ev => {
      if (d.steps.length >= 24) { toast('24 étapes maximum', 'error'); return; }
      showMenu(ev.currentTarget, STEP_DEFS.map(([t, l, ic, make]) => ({ icon: ic, label: l, run: () => { d.steps.push(Object.assign({ t }, make())); steps(); } })));
    });
    sh.querySelector('#mSave').addEventListener('click', () => {
      d.name = sh.querySelector('#mName').value.trim();
      if (!d.name) { toast('Donne un nom à l’action', 'error'); return; }
      const bad = d.steps.find(s => s.t === 'keys' && !validCombo(s.combo));
      if (bad) { toast('Combinaison invalide (ex. : ctrl+alt+1)', 'error'); return; }
      if (!d.steps.length) { toast('Ajoute au moins une étape', 'error'); return; }
      d.steps.forEach(s => { if (s.t === 'keys') s.combo = s.combo.toLowerCase().replace(/\s/g, ''); });
      send({ t: 'macro.save', macro: { id: d.id, name: d.name, icon: d.icon, color: d.color, steps: d.steps, hotkey: S.local ? (d.hotkey || '') : undefined } });
      if (mc && pin !== pinned) send({ t: 'pin.toggle', pin: 'macro:' + mc.id });
      if (!mc && pin) S.pendingPin = d.name;
      closeSheet(); toast('Action enregistrée');
    });
    const del = sh.querySelector('#mDel');
    if (del) del.addEventListener('click', () => { if (!confirm('Supprimer « ' + d.name + ' » ?')) return; send({ t: 'macro.delete', id: d.id }); closeSheet(); toast('Action supprimée'); });
  }

  /* ───────── Réglages ───────── */
  const timeAgo = t => { if (!t) return ''; const s = (Date.now() - t) / 1000; return s < 90 ? 'à l’instant' : s < 3600 ? `il y a ${Math.round(s / 60)} min` : s < 86400 ? `il y a ${Math.round(s / 3600)} h` : `il y a ${Math.round(s / 86400)} j`; };
  const setFaders = [];
  let setSig = '';
  function settingsSig() {
    const a = S.audio || {};
    return JSON.stringify([S.local, S.mode, (a.outs || []).map(d => d.id), (a.ins || []).map(d => d.id), a.out && a.out.id, a.in && a.in.id, S.duck.on, S.duck.release, S.voices.length, S.tts.voice, S.hotkeys, S.hotkeyErrors, S.pair && [S.pair.code, S.pair.devices.map(d => [d.id, d.online, d.name])], LS.get('accent', 'lagon'), S.player]);
  }
  async function renderSettings() {
    setSig = settingsSig();
    const a = S.audio || {};
    setFaders.splice(0).forEach(el => dropFader(el));
    const box = $('settings');
    const panel = (icon, title, body, extra) => `<div class="panel"${extra || ''}><div class="set-h"><span class="s-ic">${Icon(icon)}</span><h3>${esc(title)}</h3></div>${body}</div>`;
    const devList = (list, cur) => (list || []).map(d => item({ cls: cur && cur.id === d.id ? 'sel' : '', attrs: `data-dev="${esc(d.id)}"`, title: d.name, right: Icon('check', 'tick') })).join('') || item({ tag: 'div', title: 'Aucun périphérique' });
    let html = '';
    if (S.local) html += panel('qr', 'Appairer un téléphone', '<div id="pairSec"></div>');
    html += panel('headphones', 'Sortie audio', `<div class="list">${devList(a.outs, a.out)}</div>`);
    html += panel('mic', 'Micro', `<div class="list">${devList(a.ins, a.in)}</div>`);
    html += panel('duck', 'Ducking automatique', `<div class="list">${sw('setDuck', S.duck.on, 'Baisser la musique quand je parle', S.duck.active ? 'Musique baissée en ce moment' : 'Applis marquées « musique »', 'duck')}</div>
      <div class="sl-row"><span>Baisse</span><div class="fader" id="sDuckAmt"></div></div>
      <div class="sl-row"><span>Seuil de voix</span><div class="fader" id="sDuckTh"></div></div>
      <div class="field"><label>Retour du volume</label><div class="chips" id="sDuckRel">${[[400, '0,4 s'], [900, '0,9 s'], [1500, '1,5 s'], [2500, '2,5 s']].map(([ms, l]) => `<button type="button" class="chip${S.duck.release === ms ? ' on' : ''}" data-ms="${ms}">${l}</button>`).join('')}</div></div>`);
    html += panel('lock', 'Limiteur', `<div class="sl-row"><span>Volume max</span><div class="fader" id="sLimit"></div></div><p class="note">Le volume général du PC ne dépassera jamais cette valeur.</p>`);
    html += panel('speak', 'Voix du PC', S.player ? `<div class="field"><label for="sVoice">Voix</label><select class="input" id="sVoice"><option value="">Automatique (français)</option>${S.voices.map(v => `<option value="${esc(v.name)}"${S.tts.voice === v.name ? ' selected' : ''}>${esc(v.name)} — ${esc(v.lang)}</option>`).join('')}</select></div>
      <div class="sl-row"><span>Vitesse</span><div class="fader" id="sRate"></div></div>
      <div class="sl-row"><span>Volume</span><div class="fader" id="sTtsVol"></div></div>
      <button class="btn ghost sm" id="sTtsTest" type="button" style="margin-top:14px">${Icon('speak')}Tester la voix</button>` : `<p class="note" style="margin:0">Les sons et la voix sont joués par l’appli Onda du PC.</p>`);
    if (S.local && Platform.desktop) {
      const H = [['mic', 'Couper / rouvrir le micro', 'mic'], ['panic', 'Coupure d’urgence', 'shield'], ['duck', 'Ducking', 'duck'], ['live', 'Chrono du live', 'clock'], ['stop', 'Arrêter tous les sons', 'stop']];
      html += panel('keyboard', 'Raccourcis du PC', `<div class="list">${H.map(([k, l, ic]) => item({ tag: 'div', icon: ic, title: l, sub: S.hotkeyErrors.includes(S.hotkeys[k]) ? 'Déjà pris par une autre appli' : '', right: `<button class="mini${S.hotkeyErrors.includes(S.hotkeys[k]) ? ' red' : ''}" type="button" data-hk="${k}">${S.hotkeys[k] ? esc(prettyAccel(S.hotkeys[k])) : 'Définir'}</button>${S.hotkeys[k] ? `<button class="x" type="button" data-hkx="${k}" aria-label="Retirer">${Icon('x')}</button>` : ''}` })).join('')}</div><p class="note">Fonctionnent même quand Onda est en arrière-plan. Scènes, sons et actions ont aussi leur propre touche dans leur éditeur.</p>`);
      let sinks = [];
      try { sinks = await Platform.desktop.sinks(); } catch (e) { /* */ }
      const st = await Platform.desktop.settings();
      html += panel('music', 'Sortie des sons', `<div class="field" style="margin-top:0"><label for="sSink">Périphérique</label><select class="input" id="sSink"><option value="">Sortie par défaut de Windows</option>${sinks.map(s => `<option value="${esc(s.id)}"${st.sink === s.id ? ' selected' : ''}>${esc(s.label || 'Périphérique')}</option>`).join('')}</select></div><p class="note">Choisis la sortie captée par TikTok LIVE Studio pour que le public entende les sons.</p>`);
      html += panel('cam', 'Incrustation vidéo', `<div class="ov-url"><code id="ovUrl">${esc((S.pair && S.pair.overlay) || '')}</code><button class="mini" id="ovCopy" type="button">${Icon('copy')}Copier</button></div><p class="note">Ajoute cette adresse comme source navigateur (OBS, LIVE Studio…) pour afficher le titre en cours, le chrono, le minuteur et « micro coupé ». Options : <code>?style=mini</code>, <code>?only=music,chrono</code>, <code>?pos=bottom-right</code>, <code>?hidepaused</code>.</p>`);
    }
    html += panel('palette', 'Apparence', `<div class="swatches" id="accents">${ACCENTS.map(([k, l, c1, c2]) => `<button class="swatch${LS.get('accent', 'lagon') === k ? ' on' : ''}" type="button" data-acc="${k}" title="${esc(l)}" style="background:linear-gradient(135deg, ${c1}, ${c2})"></button>`).join('')}</div>
      <div class="list" style="margin-top:16px">${sw('prefHaptics', LS.get('haptics', true), 'Vibrations', '', 'phone')}${Platform.kind === 'android' ? sw('prefAwake', LS.get('awake', true), 'Écran toujours allumé', '', 'sparkle') : ''}</div>`);
    if (S.mode === 'demo') {
      html += panel('play', 'Démo', `<div class="list">${item({ icon: 'x', title: 'Quitter la démo', attrs: 'id="exitDemo"' })}</div>`);
    } else if (!S.local) {
      const t = Link.target || {};
      html += panel('monitor', 'PC', `<div class="list">${item({ tag: 'div', icon: 'monitor', title: S.name || 'PC', sub: t.host })}${Platform.kind !== 'web' || Link.hosts().length > 1 ? item({ icon: 'link', title: 'Changer de PC', attrs: 'id="switchPc"', right: Icon('chevron') }) : ''}${item({ icon: 'unlink', title: 'Oublier ce PC', cls: 'danger', attrs: 'id="forgetPc"' })}</div>`);
    }
    const prefs = [];
    if (S.local && Platform.desktop) {
      const st = await Platform.desktop.settings();
      prefs.push(sw('prefAuto', !!st.autostart, 'Lancer au démarrage de Windows', '', 'windows'));
      prefs.push(sw('prefTray', st.tray !== false, 'Rester dans la barre des tâches', 'Les téléphones restent connectés', 'monitor'));
    }
    const up = Platform.kind === 'web' ? '' : item({ icon: 'download', title: 'Rechercher une mise à jour', attrs: 'id="checkUpd"', right: Icon('chevron') });
    html += panel('wave', 'Application', `<div class="list">${prefs.join('')}${up}${item({ tag: 'div', icon: 'sparkle', title: 'Onda ' + (window.ONDA_VERSION || ''), sub: S.version && S.version !== window.ONDA_VERSION ? 'PC : Onda ' + S.version : 'Fait pour les lives TikTok' })}</div>`);
    box.innerHTML = html;

    // Liaison
    box.querySelectorAll('[data-dev]').forEach(b => b.addEventListener('click', () => {
      send({ t: 'default', id: b.dataset.dev });
      b.parentNode.querySelectorAll('.item').forEach(x => x.classList.toggle('sel', x === b));
      toast('Périphérique changé'); buzz();
    }));
    const on = (id, fn) => { const el = box.querySelector('#' + id); if (el) el.addEventListener('click', () => fn(el)); };
    wireSwitch(box.querySelector('#setDuck'), v => send({ t: 'duck', on: v }));
    const mk = (id, v, o) => { const el = box.querySelector('#' + id); if (!el) return null; const f = makeFader(el, null, o); f.v = v; f.render(); setFaders.push(el); return f; };
    mk('sDuckAmt', 1 - S.duck.amount, { onChange: () => {}, send: v => send({ t: 'duck', amount: 1 - v }), fmt: v => '−' + pct(v) + '<small>%</small>' });
    mk('sDuckTh', (S.duck.threshold + 60) / 54, { onChange: v => { S.duck.threshold = Math.round(v * 54 - 60); renderAuto(); }, send: v => send({ t: 'duck', threshold: Math.round(v * 54 - 60) }), fmt: v => Math.round(v * 54 - 60) + '<small> dB</small>', meter: () => S.lv.i });
    box.querySelectorAll('#sDuckRel .chip').forEach(b => b.addEventListener('click', () => { send({ t: 'duck', release: +b.dataset.ms }); box.querySelectorAll('#sDuckRel .chip').forEach(x => x.classList.toggle('on', x === b)); }));
    mk('sLimit', S.limit.out, { onChange: () => {}, send: v => send({ t: 'limit', out: Math.max(0.1, v) }), fmt: v => Math.max(10, pct(v)) + '<small>%</small>' });
    mk('sRate', (S.tts.rate - 0.5) / 1.5, { onChange: () => {}, send: v => send({ t: 'tts.set', rate: Math.round((0.5 + v * 1.5) * 10) / 10 }), fmt: v => '×' + (0.5 + v * 1.5).toFixed(1).replace('.', ',') });
    mk('sTtsVol', S.tts.vol, { onChange: () => {}, send: v => send({ t: 'tts.set', vol: v }) });
    const sv = box.querySelector('#sVoice'); if (sv) sv.addEventListener('change', () => send({ t: 'tts.set', voice: sv.value }));
    on('sTtsTest', () => send({ t: 'tts.say', text: 'Salut tout le monde, bienvenue dans le live !' }));
    box.querySelectorAll('[data-hk]').forEach(b => b.addEventListener('click', () => captureAccel(b, acc => send({ t: 'hotkey.set', key: b.dataset.hk, accel: acc }))));
    box.querySelectorAll('[data-hkx]').forEach(b => b.addEventListener('click', () => send({ t: 'hotkey.set', key: b.dataset.hkx, accel: '' })));
    const sk = box.querySelector('#sSink'); if (sk) sk.addEventListener('change', () => { Platform.desktop.setSetting('sink', sk.value); toast('Sortie des sons changée'); });
    on('ovCopy', () => { const u = $('ovUrl').textContent; (navigator.clipboard ? navigator.clipboard.writeText(u) : Promise.reject()).then(() => toast('Adresse copiée')).catch(() => toast(u)); });
    box.querySelectorAll('[data-acc]').forEach(b => b.addEventListener('click', () => { setAccent(b.dataset.acc); box.querySelectorAll('[data-acc]').forEach(x => x.classList.toggle('on', x === b)); }));
    wireSwitch(box.querySelector('#prefHaptics'), v => { LS.set('haptics', v); if (v) buzz(); });
    wireSwitch(box.querySelector('#prefAwake'), v => { LS.set('awake', v); Platform.keepAwake(v); });
    wireSwitch(box.querySelector('#prefAuto'), v => Platform.desktop.setSetting('autostart', v));
    wireSwitch(box.querySelector('#prefTray'), v => Platform.desktop.setSetting('tray', v));
    on('checkUpd', () => { Platform.check(true); toast('Recherche de mise à jour…'); });
    on('exitDemo', () => { location.hash = ''; location.reload(); });
    on('switchPc', () => { Link.close(true); S.everOnline = false; showConnect({ status: 'choose' }); });
    on('forgetPc', () => {
      if (!confirm('Oublier ce PC ? Il faudra le réappairer avec un nouveau code.')) return;
      send({ t: 'forget' });
      if (Link.info) Link.forget(Link.info.id);
      Link.close(true); S.everOnline = false; showConnect({ status: 'choose' });
    });
    renderPair();
  }
  function renderPair() {
    const box = document.querySelector('#settings #pairSec');
    if (!box) return;
    const p = S.pair;
    if (!p) { box.innerHTML = '<div class="list">' + item({ tag: 'div', title: 'Chargement…' }) + '</div>'; return; }
    box.innerHTML = `<div class="pair"><div class="qr">${p.qr || ''}</div><div><div class="code">${esc(p.code)}</div><div class="pair-url">${esc(p.url.replace(/#.*$/, ''))}</div><button class="mini" id="pairRenew" type="button">${Icon('refresh')}Nouveau code</button></div></div>
      <p class="note">Scanne le QR code avec l’appareil photo du téléphone ou l’appli Onda Android, sur le même Wi-Fi. Si rien ne répond : pare-feu Windows › autoriser Onda sur les réseaux privés.</p>
      ${p.devices.length ? `<div class="list" style="margin-top:14px">${p.devices.map(d => item({ tag: 'div', icon: 'phone', title: d.name, sub: d.online ? 'Connecté' : 'Vu ' + timeAgo(d.seen), right: `<span class="tag ${d.online ? 'good' : ''}">${d.online ? 'En ligne' : 'Hors ligne'}</span><button class="mini red" type="button" data-revoke="${esc(d.id)}">Retirer</button>` })).join('')}</div>` : ''}`;
    const r = box.querySelector('#pairRenew'); if (r) r.addEventListener('click', () => send({ t: 'pair.renew' }));
    box.querySelectorAll('[data-revoke]').forEach(b => b.addEventListener('click', e => { e.stopPropagation(); if (confirm('Retirer cet appareil ?')) send({ t: 'device.revoke', id: b.dataset.revoke }); }));
  }

  /* ───────── Messages de l'agent ───────── */
  const sceneSig = () => JSON.stringify(S.scenes.map(s => [s.id, s.name, s.icon, s.color, s.fade, s.extra]));
  function onMessage(m) {
    switch (m.t) {
      case 'state': {
        if (m.now) S.offset = m.now - Date.now();
        const keys = ['audio', 'media', 'scenes', 'macros', 'sounds', 'builtins', 'playing', 'music', 'hidden', 'order', 'pins', 'name', 'version', 'engine', 'player', 'voices', 'duck', 'limit', 'live', 'timer', 'soundVol', 'tts', 'hotkeys', 'hotkeyErrors', 'panic', 'solo', 'undo'];
        keys.forEach(k => { if (m[k] !== undefined) S[k] = m[k] == null && Array.isArray(S[k]) ? [] : m[k]; });
        if (S.pendingPin) { const mc = S.macros.find(x => x.name === S.pendingPin); if (mc) { S.pendingPin = null; if (!S.pins.includes('macro:' + mc.id)) send({ t: 'pin.toggle', pin: 'macro:' + mc.id }); } }
        $('pcName').textContent = S.name;
        renderMic(); renderOut(); renderMedia(); renderMixer(); renderQuick(); renderAuto(); renderClockStatic(); renderDeck();
        if (sceneSig() !== renderScenes.sig) { renderScenes.sig = sceneSig(); renderScenes(); }
        if (S.page === 'settings' && settingsSig() !== setSig && !document.querySelector('#settings .fader.drag') && !keyCap) renderSettings();
        if (m.engine && m.engine !== 'ok' && m.engine !== 'starting' && !S.engineWarned) { S.engineWarned = true; toast('Moteur audio du PC indisponible', 'error'); }
        break;
      }
      case 'lv': S.lv = m; break;
      case 'icons': Object.assign(S.icons, m.icons); renderQuick(); mixStrips.forEach((el, k) => { const a = ((S.audio && S.audio.apps) || []).find(x => x.key === k); if (a) updateAppStrip(el, a); }); break;
      case 'cover': S.covers[m.id] = m.data; renderMedia(); break;
      case 'scene': setActiveScene(m.id, false); break;
      case 'macro': if (m.running) S.running.add(m.id); else S.running.delete(m.id); syncPlaying(); break;
      case 'toast': toast(m.text, m.kind === 'error' ? 'error' : ''); break;
      case 'alarm': toast(m.text, 'alarm'); buzz([200, 100, 200, 100, 400]); break;
      case 'pair': {
        const before = S.pair ? S.pair.devices.length : null;
        S.pair = m;
        if (before != null && m.devices.length > before) toast('Nouvel appareil appairé : ' + m.devices[m.devices.length - 1].name);
        if (S.page === 'settings') renderPair();
        break;
      }
    }
  }

  /* ───────── Affichage console / connexion ───────── */
  function showConsole() {
    const app = $('app');
    app.classList.remove('booting'); app.classList.add('ui');
    $('connect').hidden = true;
    $('console').hidden = false;
    $('dock').hidden = false;
    $('rail').hidden = false;
    $('topActions').hidden = false;
    $('offline').hidden = true;
    $('console').classList.remove('stale');
    $('pcChip').className = 'pc on';
    if (Platform.kind === 'android') Platform.keepAwake(LS.get('awake', true));
    else Platform.keepAwake(true);
    send({ t: 'meters', on: !document.hidden });
    go(S.page);
  }

  function showConnect(st) {
    const app = $('app');
    app.classList.remove('booting', 'ui');
    closeSheet();
    $('console').hidden = true; $('dock').hidden = true; $('rail').hidden = true; $('topActions').hidden = true; $('offline').hidden = true;
    $('pageTitle').textContent = '';
    const c = $('connect');
    c.hidden = false;
    const hero = (title, sub) => `<div class="c-hero"><div class="c-logo">${Icon('wave')}</div><h1>${esc(title)}</h1>${sub ? `<p>${esc(sub)}</p>` : ''}</div>`;
    const err = st.error ? esc(st.error) : '';

    if (st.status === 'connecting') {
      c.innerHTML = hero('Onda', 'Connexion à ' + (st.name || 'ton PC') + '…') + '<div class="progress indet"><i></i></div>';
      return;
    }
    if (Platform.hosted) {
      const feat = (ic, t) => `<div class="c-feat">${Icon(ic)}<b>${esc(t)}</b></div>`;
      c.innerHTML = hero('Onda', 'La console audio de tes lives TikTok') + `
        <div class="c-feats">${feat('mic', 'Micro, toux et ducking')}${feat('sliders', 'Mixeur par appli')}${feat('deck', 'Sons et voix sur le PC')}${feat('layers', 'Scènes et macros')}</div>
        <div class="c-block"><h2>Installer</h2><div class="dl"><button class="btn ghost" id="dlWin" type="button">${Icon('windows')}Windows</button><button class="btn ghost" id="dlApk" type="button">${Icon('android')}Android</button></div>
        <p class="note">Installe Onda sur le PC qui stream, puis scanne le QR code affiché dans ses réglages avec ton téléphone.</p></div>
        <div class="c-block"><button class="btn primary" id="demoBtn" type="button">${Icon('play')}Essayer la démo</button></div>`;
      const dl = async re => { try { const rel = await Platform.latestRelease(); const u = Platform.asset(rel, re); Platform.openExternal(u || `https://github.com/${Platform.repo}/releases/latest`); } catch (e) { Platform.openExternal(`https://github.com/${Platform.repo}/releases/latest`); } };
      $('dlWin').addEventListener('click', () => dl(/Setup.*\.exe$/i));
      $('dlApk').addEventListener('click', () => dl(/\.apk$/i));
      $('demoBtn').addEventListener('click', startDemo);
      return;
    }
    if (Platform.kind === 'web') {
      c.innerHTML = hero(st.name || 'Onda', 'Entre le code affiché dans Onda sur le PC') + `
        <div class="c-block"><div class="code-boxes" id="codeBoxes">${'<input inputmode="numeric" maxlength="1" autocomplete="one-time-code">'.repeat(6)}</div><div class="err" id="codeErr">${err}</div>
        <button class="btn primary" id="pairGo" type="button" style="margin-top:8px">Connecter</button></div>`;
      wireCode(code => Link.connect({ host: location.host, code }));
      return;
    }
    const saved = Link.hosts();
    c.innerHTML = hero('Onda', st.status === 'offline' ? 'PC injoignable' : 'Connecte ton téléphone au PC') + `
      ${saved.length ? `<div class="c-block"><h2>Mes PC</h2><div class="list">${saved.map(h => item({ icon: 'monitor', title: h.name || h.host, sub: h.host + (h.token ? '' : ' · à réappairer'), attrs: `data-host="${esc(h.id)}"`, right: Icon('chevron') })).join('')}</div></div>` : ''}
      <div class="c-block"><button class="btn primary" id="scanQr" type="button">${Icon('qr')}Scanner le QR code</button>
      <button class="btn ghost" id="findPc" type="button" style="margin-top:10px">${Icon('wifi')}Rechercher sur le Wi-Fi</button>
      <div class="progress" id="findProg" hidden><i></i></div><div class="list" id="found" style="margin-top:10px" hidden></div></div>
      <div class="c-block"><h2>Saisie manuelle</h2>
        <div class="field"><label for="hostIn">Adresse du PC</label><input class="input" id="hostIn" placeholder="192.168.1.20" inputmode="decimal" value="${esc(st.host || '')}"></div>
        <div class="field"><label>Code d’appairage</label><div class="code-boxes" id="codeBoxes">${'<input inputmode="numeric" maxlength="1">'.repeat(6)}</div></div>
        <div class="err" id="codeErr">${err}</div>
        <button class="btn ghost" id="pairGo" type="button">Connecter</button></div>`;
    c.querySelectorAll('[data-host]').forEach(b => b.addEventListener('click', () => {
      const h = Link.hosts().find(x => x.id === b.dataset.host); if (!h) return;
      if (!h.token) { $('hostIn').value = h.host.replace(/:47800$/, ''); $('codeBoxes').querySelector('input').focus(); return; }
      Link.connect({ host: h.host, token: h.token });
    }));
    $('scanQr').addEventListener('click', scanQr);
    $('findPc').addEventListener('click', async () => {
      const prog = $('findProg'), list = $('found');
      prog.hidden = false; list.hidden = false; list.innerHTML = '';
      $('findPc').disabled = true;
      const found = await Link.scan(f => {
        const known = Link.hosts().find(h => h.id === f.id && h.token);
        list.insertAdjacentHTML('beforeend', item({ icon: 'monitor', title: f.name, sub: f.host + (known ? ' · appairé' : ''), attrs: `data-f="${esc(f.host)}" data-id="${esc(f.id)}"`, right: Icon('chevron') }));
        list.lastElementChild.addEventListener('click', () => {
          const k = Link.hosts().find(h => h.id === f.id && h.token);
          if (k) Link.connect({ host: f.host, token: k.token });
          else { $('hostIn').value = f.host.replace(/:47800$/, ''); $('codeBoxes').querySelector('input').focus(); }
        });
      }, p => { prog.firstElementChild.style.width = Math.round(p * 100) + '%'; });
      prog.hidden = true; $('findPc').disabled = false;
      if (!found.length) list.innerHTML = item({ tag: 'div', title: 'Aucun PC trouvé', sub: 'Onda doit être ouvert sur le PC, sur le même Wi-Fi' });
    });
    wireCode(code => { const host = $('hostIn').value.trim(); if (!host) { $('codeErr').textContent = 'Entre l’adresse du PC'; return; } Link.connect({ host, code }); });
  }

  function wireCode(goFn) {
    const boxes = [...$('codeBoxes').querySelectorAll('input')];
    const val = () => boxes.map(b => b.value).join('');
    boxes.forEach((b, i) => {
      b.addEventListener('input', () => {
        const d = b.value.replace(/\D/g, '');
        if (d.length > 1) { d.split('').slice(0, 6 - i).forEach((ch, j) => { boxes[i + j].value = ch; }); boxes[Math.min(5, i + d.length)].focus(); }
        else { b.value = d; if (d && i < 5) boxes[i + 1].focus(); }
        if (val().length === 6 && document.activeElement === boxes[5] && Platform.kind === 'web') submit();
      });
      b.addEventListener('keydown', e => { if (e.key === 'Backspace' && !b.value && i > 0) boxes[i - 1].focus(); if (e.key === 'Enter') submit(); });
    });
    function submit() { const v = val(); if (!/^\d{6}$/.test(v)) { $('codeErr').textContent = 'Le code fait 6 chiffres'; return; } $('codeErr').textContent = ''; goFn(v); }
    $('pairGo').addEventListener('click', submit);
    if (Platform.kind === 'web') setTimeout(() => boxes[0].focus(), 50);
  }

  /* ───────── Scanner de QR code (Android) ───────── */
  function loadJsQR() {
    if (window.jsQR) return Promise.resolve();
    return new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'js/vendor/jsQR.js'; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
  }
  async function scanQr() {
    let stream;
    try {
      await loadJsQR();
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    } catch (e) { toast('Caméra indisponible : autorise-la dans les réglages du téléphone', 'error'); return; }
    const ov = document.createElement('div');
    ov.className = 'scanner';
    ov.innerHTML = `<video playsinline muted></video><div class="frame"></div><div class="bar"><span>Vise le QR code affiché dans Onda sur le PC</span><button class="btn ghost" type="button" style="max-width:260px">Annuler</button></div>`;
    document.body.appendChild(ov);
    const video = ov.querySelector('video');
    video.srcObject = stream;
    await video.play().catch(() => {});
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    let done = false;
    const stop = () => { done = true; stream.getTracks().forEach(t => t.stop()); ov.remove(); };
    ov.querySelector('button').addEventListener('click', stop);
    const tick = () => {
      if (done) return;
      if (video.readyState >= 2 && video.videoWidth) {
        const w = 640, h = Math.round(640 * video.videoHeight / video.videoWidth);
        canvas.width = w; canvas.height = h;
        ctx.drawImage(video, 0, 0, w, h);
        const r = window.jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'dontInvert' });
        const m = r && /^https?:\/\/([^/#]+)\/?#p=(\d{6})/.exec(r.data);
        if (m) { stop(); buzz(); Link.connect({ host: m[1], code: m[2] }); return; }
      }
      setTimeout(tick, 120);
    };
    tick();
  }

  /* ───────── Démo ───────── */
  function startDemo() {
    Link.close(true);
    S.mode = 'demo'; S.local = false;
    if (location.hash !== '#demo') history.replaceState(null, '', '#demo');
    demo = Demo.start(m => { if (m.t === 'auth') { S.online = true; showConsole(); } else onMessage(m); });
  }

  /* ───────── Mise en place ───────── */
  function initConsole() {
    layoutLive();
    $('logo').innerHTML = Icon('wave');
    $('railLogo').innerHTML = Icon('wave');
    $('railFoot').innerHTML = `<button class="rail-mic" id="railMic" type="button" aria-label="Micro">${Icon('mic')}</button><span class="rail-ver">v${esc(window.ONDA_VERSION || '')}</span>`;
    $('railMic').addEventListener('click', () => { const a = S.audio; if (a && a.in) setMic(!a.in.mute); });
    document.querySelector('.dock [data-go="live"]').insertAdjacentHTML('beforeend', '<i class="mic-dot" hidden></i>');
    $('inIc').innerHTML = Icon('mic');
    $('sbIc').innerHTML = Icon('music');
    $('micDevBtn').innerHTML = Icon('sliders');
    $('panicBtn').innerHTML = Icon('shield');
    $('panicIc').innerHTML = Icon('shield');
    $('qDuckIc').innerHTML = Icon('duck');
    $('qHoldIc').innerHTML = Icon('micOff');
    $('mPrev').innerHTML = Icon('prev'); $('mNext').innerHTML = Icon('next');
    $('mShuffle').innerHTML = Icon('shuffle'); $('mShuffle').classList.add('mode'); $('mRepeat').classList.add('mode');
    $('ttsIc').innerHTML = Icon('speak'); $('ttsGo').innerHTML = Icon('play');
    $('stopAll').innerHTML = `${Icon('stop')}Tout arrêter`;
    fillIcons();
    fIn = makeFader($('faderIn'), 'in', { meter: () => S.lv.i, label: 'Volume du micro' });
    fOut = makeFader($('faderOut'), 'out', { meter: () => S.lv.o, label: 'Volume général' });
    fSb = makeFader($('faderSb'), null, { onChange: () => {}, send: v => send({ t: 'sound.vol', v }), label: 'Volume des sons' });
    holdable($('micBtn'), () => { const a = S.audio; if (a && a.in) setMic(!a.in.mute); }, coughStart, coughEnd);
    holdable($('qHold'), null, coughStart, coughEnd);
    $('qHold').addEventListener('click', () => { if (!coughing) toast('Maintiens appuyé pour couper le micro'); });
    $('qDuck').addEventListener('click', () => { buzz(); S.duck.on = !S.duck.on; renderAuto(); send({ t: 'duck', on: S.duck.on }); toast(S.duck.on ? 'Ducking activé : la musique baisse quand tu parles' : 'Ducking désactivé'); });
    $('micDevBtn').addEventListener('click', ev => {
      const a = S.audio || {};
      showMenu(ev.currentTarget, [{ head: 'Micro' }].concat((a.ins || []).map(d => ({ icon: a.in && a.in.id === d.id ? 'check' : 'mic', label: d.name, run: () => { send({ t: 'default', id: d.id }); toast('Micro changé'); } }))));
    });
    $('outName').addEventListener('click', ev => {
      const a = S.audio || {};
      showMenu(ev.currentTarget, [{ head: 'Sortie audio' }].concat((a.outs || []).map(d => ({ icon: a.out && a.out.id === d.id ? 'check' : 'headphones', label: d.name, run: () => { send({ t: 'default', id: d.id }); toast('Sortie changée'); } }))));
    });
    $('outMute').addEventListener('click', () => {
      const a = S.audio; if (!a || !a.out) return;
      a.out.mute = !a.out.mute; renderOut(); buzz();
      send({ t: 'mute', target: 'out', v: a.out.mute });
    });
    $('mPlay').addEventListener('click', () => media('toggle'));
    $('mPrev').addEventListener('click', () => media('prev'));
    $('mNext').addEventListener('click', () => media('next'));
    $('mShuffle').addEventListener('click', () => media('shuffle'));
    $('mRepeat').addEventListener('click', () => media('repeat'));
    wireSeek();
    $('scenesEdit').addEventListener('click', () => { S.editScenes = !S.editScenes; renderScenes(); });
    $('undoBtn').addEventListener('click', () => { send({ t: 'undo' }); buzz(); });
    $('liveBtn').addEventListener('click', () => { buzz(); send({ t: S.live && S.live.start ? 'live.stop' : 'live.start' }); });
    $('onAir').addEventListener('click', ev => {
      const live = S.live && S.live.start;
      showMenu(ev.currentTarget, [
        { icon: live ? 'stop' : 'live', label: live ? 'Arrêter le chrono' : 'Démarrer le chrono du live', run: () => send({ t: live ? 'live.stop' : 'live.start' }) },
        { icon: 'timer', label: 'Minuteur 5 min', run: () => send({ t: 'timer.start', sec: 300 }) },
        { icon: 'timer', label: 'Minuteur 10 min', run: () => send({ t: 'timer.start', sec: 600 }) },
      ]);
    });
    $('panicBtn').addEventListener('click', () => { buzz([30, 30, 30]); send({ t: 'panic' }); });
    $('panicOff').addEventListener('click', () => { buzz(); send({ t: 'panic', v: false }); });
    $('pcChip').addEventListener('click', () => go('settings'));
    $('soloOff').addEventListener('click', () => send({ t: 'solo', key: S.solo }));
    $('hiddenToggle').addEventListener('click', () => { S.showHidden = !S.showHidden; renderMixer(); });
    document.querySelectorAll('#mxFilter button').forEach(b => b.addEventListener('click', () => { S.mxFilter = b.dataset.f; LS.set('mxFilter', S.mxFilter); renderMixer(); }));
    document.querySelectorAll('#deckSeg button').forEach(b => b.addEventListener('click', () => { S.deckTab = b.dataset.d; LS.set('deckTab', S.deckTab); renderDeck(); }));
    $('deckEdit').addEventListener('click', () => { S.editDeck = !S.editDeck; renderDeck(); });
    $('deckAdd').addEventListener('click', ev => { if (S.deckTab === 'sounds') addSoundMenu(ev.currentTarget); else openMacroEditor(null); });
    $('stopAll').addEventListener('click', () => { buzz(); send({ t: 'sound.stop' }); });
    const say = () => { const v = $('ttsIn').value.trim(); if (!v) return; send({ t: 'tts.say', text: v }); $('ttsIn').value = ''; buzz(); toast('Le PC parle…'); };
    $('ttsGo').addEventListener('click', say);
    $('ttsIn').addEventListener('keydown', e => { if (e.key === 'Enter') say(); });
    document.querySelectorAll('[data-goto]').forEach(b => b.addEventListener('click', () => go(b.dataset.goto)));
    $('scrim').addEventListener('click', closeSheet);
    document.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => { go(b.dataset.go); buzz(6); }));
    S.page = LS.get('page', 'live');
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') { closeMenu(); closeSheet(); }
      if (S.sheet || keyCap || /INPUT|SELECT|TEXTAREA/.test((e.target && e.target.tagName) || '')) return;
      if (e.key === 'm' || e.key === 'M') { const a = S.audio; if (a && a.in) setMic(!a.in.mute); }
      if (e.key >= '1' && e.key <= '4' && !e.ctrlKey && !e.altKey) go(['live', 'mixer', 'deck', 'settings'][+e.key - 1]);
    });
    requestAnimationFrame(frame);
  }

  Link.on('message', onMessage);
  Link.on('status', st => {
    if (S.mode !== 'link') return;
    switch (st.status) {
      case 'online':
        S.online = true; S.everOnline = true; S.local = !!st.local;
        document.body.classList.toggle('local', S.local);
        showConsole();
        break;
      case 'offline':
        S.online = false;
        if (S.everOnline || S.local) {
          $('offline').hidden = false;
          $('offlineText').textContent = S.local ? 'Démarrage du service audio…' : 'Reconnexion au PC…';
          $('console').classList.add('stale');
          $('pcChip').className = 'pc off';
        } else if (st.retry >= 2) {
          showConnect({ status: 'offline', host: (Link.target && Link.target.host || '').replace(/:47800$/, '') });
          if (st.retry === 2 && Platform.kind === 'android') {
            const rec = Link.hosts().find(h => h.host === (Link.target && Link.target.host));
            if (rec) Link.relocate(rec).then(host => { if (host && Link.status !== 'online') Link.connect({ host, token: rec.token }); });
          }
        } else showConnect({ status: 'connecting', name: (Link.hosts()[0] || {}).name });
        break;
      case 'connecting': case 'pairing':
        if (!S.everOnline && !S.local) showConnect({ status: 'connecting', name: st.info && st.info.name });
        break;
      case 'needpair':
        S.online = false; S.everOnline = false;
        showConnect({ status: 'needpair', error: st.error, name: st.name, host: (Link.target && Link.target.host || '').replace(/:47800$/, '') });
        break;
      case 'error':
        showConnect({ status: 'error', error: st.error });
        break;
    }
  });
  Platform.onUpdate(u => {
    if (u.status === 'ready') toast('Mise à jour ' + u.version + ' prête : elle s’installe à la fermeture');
    if (u.status === 'available') { if (confirm(`Onda ${u.version} est disponible. Installer maintenant ?`)) Platform.install(); }
    if (u.manual && u.status === 'uptodate') toast('Onda est à jour');
    if (u.manual && u.status === 'error') toast(u.message || 'Mise à jour impossible', 'error');
  });
  document.addEventListener('visibilitychange', () => { if (S.online) send({ t: 'meters', on: !document.hidden }); });

  async function boot() {
    setAccent(LS.get('accent', 'lagon'));
    if (Platform.kind === 'windows') document.body.classList.add('desktop');
    document.body.classList.add('k-' + Platform.kind);
    initConsole();
    if (/^#demo/.test(location.hash)) { startDemo(); return; }
    S.mode = 'link';
    if (Platform.kind === 'windows') {
      const d = await Platform.desktop.info();
      S.local = true;
      Link.connect({ host: '127.0.0.1:' + d.port, token: d.token, local: true });
      setTimeout(() => Platform.check(false), 8000);
      return;
    }
    if (Platform.hosted) { showConnect({ status: 'choose' }); return; }
    if (Platform.kind === 'web') {
      const m = /#p=(\d{6})/.exec(location.hash);
      if (m) { history.replaceState(null, '', location.pathname); Link.connect({ host: location.host, code: m[1] }); }
      else Link.connect({ host: location.host });
      return;
    }
    setTimeout(() => Platform.check(false), 6000);
    const last = Link.hosts().find(h => h.token);
    if (last) Link.connect({ host: last.host, token: last.token });
    else showConnect({ status: 'choose' });
  }
  boot();
})();
