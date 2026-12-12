/* Onda — interface de la télécommande. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clamp = v => Math.max(0, Math.min(1, v));
  const pct = v => Math.round(clamp(v) * 100);
  const LS = { get: (k, d) => { try { const v = localStorage.getItem('onda.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set: (k, v) => { try { localStorage.setItem('onda.' + k, JSON.stringify(v)); } catch (e) { /* plein */ } } };

  const S = {
    mode: null, online: false, everOnline: false, local: false,
    audio: null, media: null, scenes: [], shortcuts: [], music: [], hidden: [], order: [], name: '', engine: 'starting',
    icons: {}, covers: {}, lv: { o: 0, i: 0, a: {} }, pair: null,
    activeScene: LS.get('scene', null), mediaApp: null, tab: 'live',
    editScenes: false, editKeys: false, showHidden: false, sheet: null,
  };
  let demo = null;
  const send = m => (S.mode === 'demo' ? demo && demo.send(m) : Link.send(m));

  /* ───────── Utilitaires d'interface ───────── */
  let toastTimer = null;
  function toast(text, kind) {
    const t = $('toast');
    t.textContent = text;
    t.className = 'toast show' + (kind === 'error' ? ' error' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.className = 'toast' + (kind === 'error' ? ' error' : ''); }, 2200);
  }
  function fillIcons(root) { (root || document).querySelectorAll('[data-ic]').forEach(el => { el.innerHTML = Icon(el.dataset.ic); }); }
  function buzz() { if (navigator.vibrate) try { navigator.vibrate(12); } catch (e) { /* */ } }

  /* ───────── Faders ───────── */
  const faders = new Set();
  function makeFader(el, target, opts) {
    opts = opts || {};
    el.innerHTML = '<div class="f-fill"></div><div class="f-meter"></div><span class="f-val"></span>';
    el.tabIndex = 0;
    el.setAttribute('role', 'slider');
    el.setAttribute('aria-valuemin', '0');
    el.setAttribute('aria-valuemax', '100');
    const f = { el, target, v: 0, lock: 0, drag: null, sent: 0, timer: null, m: 0, onChange: opts.onChange, meter: opts.meter };
    el._f = f;
    const val = el.querySelector('.f-val');
    f.render = () => {
      el.style.setProperty('--v', f.v.toFixed(4));
      val.innerHTML = pct(f.v) + '<small>%</small>';
      el.setAttribute('aria-valuenow', pct(f.v));
    };
    f.local = v => {
      f.v = clamp(v); f.render(); f.lock = Date.now() + 900;
      if (f.onChange) { f.onChange(f.v); return; }
      const now = Date.now();
      clearTimeout(f.timer);
      if (now - f.sent > 45) { f.sent = now; send({ t: 'vol', target: f.target, v: f.v }); }
      else f.timer = setTimeout(() => { f.sent = Date.now(); send({ t: 'vol', target: f.target, v: f.v }); }, 50);
    };
    f.remote = (v, muted) => {
      el.classList.toggle('muted', !!muted);
      if (f.drag || Date.now() < f.lock) return;
      f.v = clamp(v); f.render();
    };
    el.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      f.drag = { x: e.clientX, v: f.v, moved: false, id: e.pointerId };
      try { el.setPointerCapture(e.pointerId); } catch (err) { /* */ }
    });
    el.addEventListener('pointermove', e => {
      const d = f.drag; if (!d || d.id !== e.pointerId) return;
      const dx = e.clientX - d.x;
      if (!d.moved && Math.abs(dx) < 4) return;
      d.moved = true; el.classList.add('drag');
      f.local(d.v + dx / Math.max(120, el.clientWidth));
    });
    const end = e => {
      const d = f.drag; if (!d || (e && d.id !== e.pointerId)) return;
      f.drag = null; el.classList.remove('drag');
      if (d.moved && !f.onChange) { clearTimeout(f.timer); send({ t: 'vol', target: f.target, v: f.v }); }
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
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

  // Niveaux en direct (échelle de 60 dB, retombée douce)
  const lvl = p => { if (!p || p < 0.001) return 0; return clamp((20 * Math.log10(p) + 60) / 60); };
  let micDisp = 0;
  function frame() {
    for (const f of faders) {
      if (!f.meter) continue;
      const t = lvl(f.meter());
      f.m = t > f.m ? t : Math.max(t, f.m - 0.035);
      f.el.style.setProperty('--m', f.m.toFixed(3));
    }
    const a = S.audio, micOn = a && a.in && !a.in.mute;
    const t = micOn ? lvl(S.lv.i) : 0;
    micDisp = t > micDisp ? t : Math.max(t, micDisp - 0.04);
    $('micBtn').style.setProperty('--lv', micDisp.toFixed(3));
    requestAnimationFrame(frame);
  }

  /* ───────── Console : micro et sortie ───────── */
  let fIn, fOut;
  function initConsole() {
    $('logo').innerHTML = Icon('wave');
    $('btnSettings').innerHTML = Icon('gear');
    $('inIc').innerHTML = Icon('mic');
    $('mPrev').innerHTML = Icon('prev'); $('mNext').innerHTML = Icon('next');
    fillIcons();
    fIn = makeFader($('faderIn'), 'in', { meter: () => S.lv.i });
    fOut = makeFader($('faderOut'), 'out', { meter: () => S.lv.o });
    let lastTap = 0;
    $('micBtn').addEventListener('click', () => {
      const now = Date.now(); if (now - lastTap < 350) return; lastTap = now;
      const a = S.audio; if (!a || !a.in) return;
      a.in.mute = !a.in.mute; renderMic(); buzz();
      send({ t: 'mute', target: 'in', v: a.in.mute });
    });
    $('outMute').addEventListener('click', () => {
      const a = S.audio; if (!a || !a.out) return;
      a.out.mute = !a.out.mute; renderOut(); buzz();
      send({ t: 'mute', target: 'out', v: a.out.mute });
    });
    $('mPlay').addEventListener('click', () => { media('toggle'); });
    $('mPrev').addEventListener('click', () => media('prev'));
    $('mNext').addEventListener('click', () => media('next'));
    $('scenesEdit').addEventListener('click', () => { S.editScenes = !S.editScenes; renderScenes(); });
    $('keysEdit').addEventListener('click', () => { S.editKeys = !S.editKeys; renderKeys(); });
    $('hiddenToggle').addEventListener('click', () => { S.showHidden = !S.showHidden; renderApps(); });
    $('btnSettings').addEventListener('click', () => openSettings());
    $('pcChip').addEventListener('click', () => openSettings());
    $('scrim').addEventListener('click', closeSheet);
    document.querySelectorAll('#tabs [data-go]').forEach(b => b.addEventListener('click', () => {
      if (b.dataset.go === 'settings') { openSettings(); return; }
      setTab(b.dataset.go);
    }));
    setTab(LS.get('tab', 'live'));
    document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeMenu(); closeSheet(); } });
    requestAnimationFrame(frame);
  }
  function setTab(t) {
    S.tab = t; LS.set('tab', t);
    $('console').dataset.tab = t;
    document.querySelectorAll('#tabs [data-go]').forEach(b => b.classList.toggle('on', b.dataset.go === t));
    window.scrollTo(0, 0);
  }
  function media(a) {
    const s = currentMedia();
    if (s && a === 'toggle') { s.status = s.status === 'playing' ? 'paused' : 'playing'; renderMedia(); }
    send({ t: 'media', a, app: s ? s.app : null });
    buzz();
  }

  function renderMic() {
    const a = S.audio, inn = a && a.in;
    const btn = $('micBtn'), hero = btn.closest('.hero');
    btn.classList.toggle('unknown', !inn);
    btn.classList.toggle('muted', !!(inn && inn.mute));
    hero.classList.toggle('muted', !!(inn && inn.mute));
    btn.setAttribute('aria-pressed', inn && inn.mute ? 'true' : 'false');
    $('micIcon').innerHTML = Icon(inn && inn.mute ? 'micOff' : 'mic');
    $('micState').textContent = !inn ? 'Aucun micro' : inn.mute ? 'Micro coupé' : 'Micro ouvert';
    $('micName').textContent = inn ? inn.name : '';
    $('faderIn').classList.toggle('disabled', !inn);
    if (inn) fIn.remote(inn.vol, inn.mute);
  }
  function renderOut() {
    const o = S.audio && S.audio.out;
    const b = $('outMute');
    b.innerHTML = Icon(o && o.mute ? 'speakerOff' : 'speaker');
    b.classList.toggle('muted', !!(o && o.mute));
    $('outName').textContent = o ? o.name : 'Aucune sortie audio';
    $('faderOut').classList.toggle('disabled', !o);
    if (o) fOut.remote(o.vol, o.mute);
  }

  /* ───────── Lecture en cours ───────── */
  function currentMedia() {
    const m = S.media; if (!m || !m.sessions || !m.sessions.length) return null;
    return m.sessions.find(s => s.app === S.mediaApp) || m.sessions.find(s => s.app === m.current) || m.sessions.find(s => s.status === 'playing') || m.sessions[0];
  }
  function renderMedia() {
    const s = currentMedia();
    $('mediaTitle').textContent = s ? (s.title || s.name) : 'Aucune lecture';
    $('mediaArtist').textContent = s ? s.artist : '';
    $('mediaApp').textContent = s ? s.name : '';
    const cov = s && s.cover && S.covers[s.cover];
    const c = $('cover');
    c.style.backgroundImage = cov ? `url("${cov}")` : '';
    c.innerHTML = cov ? '' : Icon('music');
    $('mPlay').innerHTML = Icon(s && s.status === 'playing' ? 'pause' : 'play');
    $('mPrev').disabled = !!(s && s.prev === false);
    $('mNext').disabled = !!(s && s.next === false);
    const list = (S.media && S.media.sessions) || [];
    $('mediaSources').innerHTML = list.length > 1 ? list.map(x => `<button class="chip${s && x.app === s.app ? ' on' : ''}" data-app="${esc(x.app)}" type="button">${esc(x.name)}</button>`).join('') : '';
    $('mediaSources').querySelectorAll('[data-app]').forEach(b => b.addEventListener('click', () => { S.mediaApp = b.dataset.app; renderMedia(); }));
  }

  /* ───────── Scènes ───────── */
  const SCENE_ICONS = ['live', 'talk', 'coffee', 'flag', 'star', 'music', 'moon', 'bolt', 'mic', 'headphones'];
  const sceneIcon = i => i === 'pause' ? 'coffee' : i === 'end' ? 'flag' : (Icon.has(i) ? i : 'star');
  function renderScenes() {
    const g = $('scenes');
    g.classList.toggle('editing', S.editScenes);
    $('scenesEdit').textContent = S.editScenes ? 'Terminé' : 'Modifier';
    $('scenesEdit').classList.toggle('on', S.editScenes);
    g.innerHTML = S.scenes.map(sc => `<button class="scene${sc.id === S.activeScene ? ' active' : ''}" type="button" data-id="${esc(sc.id)}" data-icon="${esc(sceneIcon(sc.icon))}"><span class="s-ic">${Icon(sceneIcon(sc.icon))}</span><span class="s-name">${esc(sc.name)}</span></button>`).join('')
      + (S.editScenes || !S.scenes.length ? `<button class="scene add" type="button" data-add="1">${Icon('plus')}Nouvelle scène</button>` : '');
    g.querySelectorAll('.scene').forEach(b => b.addEventListener('click', () => {
      if (b.dataset.add) { openSceneEditor(null); return; }
      const sc = S.scenes.find(x => x.id === b.dataset.id); if (!sc) return;
      if (S.editScenes) { openSceneEditor(sc); return; }
      send({ t: 'scene.apply', id: sc.id }); buzz();
      setActiveScene(sc.id, true);
    }));
  }
  function setActiveScene(id, flash) {
    S.activeScene = id; LS.set('scene', id);
    document.querySelectorAll('#scenes .scene').forEach(b => {
      b.classList.toggle('active', b.dataset.id === id);
      if (flash && b.dataset.id === id) { b.classList.remove('flash'); void b.offsetWidth; b.classList.add('flash'); }
    });
  }

  /* ───────── Applications ───────── */
  const appEls = new Map();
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
  function appRow(a) {
    const el = document.createElement('div');
    el.className = 'app';
    el.innerHTML = `<div class="a-ic"></div><div class="a-name"><b></b><span></span></div><button class="btn-mute" type="button"></button><button class="a-more" type="button" aria-label="Options">${Icon('dots')}</button><div class="fader"></div>`;
    const f = makeFader(el.querySelector('.fader'), 'app:' + a.key, { meter: () => S.lv.a[a.key] || 0 });
    el.querySelector('.btn-mute').addEventListener('click', () => {
      const cur = ((S.audio && S.audio.apps) || []).find(x => x.key === a.key); if (!cur) return;
      cur.mute = !cur.mute; updateRow(el, cur); buzz();
      send({ t: 'mute', target: 'app:' + a.key, v: cur.mute });
    });
    el.querySelector('.a-more').addEventListener('click', ev => appMenu(ev.currentTarget, a.key));
    el._fader = f;
    return el;
  }
  function updateRow(el, a) {
    const icon = S.icons[a.key];
    const ic = el.querySelector('.a-ic');
    if (icon) { if (ic._icon !== icon) { ic.style.backgroundImage = `url("${icon}")`; ic.innerHTML = ''; ic._icon = icon; } }
    else if (!ic._icon) ic.innerHTML = Icon(a.sys ? 'speaker' : 'grid');
    el.querySelector('.a-name b').textContent = a.name;
    const tags = [];
    if (isLive(a.key)) tags.push(`<span class="badge live">${Icon('live')}Live</span>`);
    if (isMusic(a.key)) tags.push(`<span class="badge">${Icon('music')}Musique</span>`);
    if (!tags.length) tags.push(a.active ? 'En lecture' : 'Silencieux');
    el.querySelector('.a-name span').innerHTML = tags.join('');
    el.classList.toggle('quiet', !a.active);
    const m = el.querySelector('.btn-mute');
    m.innerHTML = Icon(a.mute ? 'speakerOff' : 'speaker');
    m.classList.toggle('muted', !!a.mute);
    m.setAttribute('aria-label', (a.mute ? 'Réactiver ' : 'Couper ') + a.name);
    el._fader.remote(a.vol, a.mute);
  }
  function renderApps() {
    const all = sortedApps();
    const shown = all.filter(a => !S.hidden.includes(a.key));
    const hid = all.filter(a => S.hidden.includes(a.key));
    const place = (box, list) => {
      list.forEach((a, i) => {
        let el = appEls.get(a.key);
        if (!el) { el = appRow(a); appEls.set(a.key, el); }
        updateRow(el, a);
        if (box.children[i] !== el) box.insertBefore(el, box.children[i] || null);
      });
    };
    const keep = new Set(all.map(a => a.key));
    for (const [k, el] of appEls) if (!keep.has(k)) { dropFader(el.querySelector('.fader')); el.remove(); appEls.delete(k); }
    place($('apps'), shown);
    if (S.showHidden) place($('appsHidden'), hid);
    else hid.forEach(a => { const el = appEls.get(a.key); if (el && el.parentNode) el.remove(); });
    $('appsHidden').hidden = !S.showHidden || !hid.length;
    $('hiddenToggle').hidden = !hid.length;
    $('hiddenToggle').innerHTML = `${Icon(S.showHidden ? 'eye' : 'eyeOff')}${hid.length} appli${hid.length > 1 ? 's' : ''} masquée${hid.length > 1 ? 's' : ''}`;
    $('appsEmpty').hidden = !!shown.length || !S.audio;
    $('appCount').textContent = shown.length ? String(shown.length) : '';
  }

  /* ───────── Menu contextuel ───────── */
  let menuEl = null;
  function closeMenu() { if (menuEl) { menuEl.remove(); menuEl = null; } }
  function showMenu(anchor, items) {
    closeMenu();
    const m = document.createElement('div');
    m.className = 'menu';
    m.innerHTML = items.map((it, i) => `<button type="button" data-i="${i}">${Icon(it.icon)}${esc(it.label)}</button>`).join('');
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
    showMenu(anchor, [
      { icon: 'music', label: isMusic(key) ? 'Ne plus traiter comme musique' : 'Traiter comme musique', run: () => send({ t: 'music.toggle', key }) },
      { icon: 'chevron', label: 'Placer en premier', run: () => send({ t: 'app.order', order: [key].concat(order.filter(k => k !== key)) }) },
      { icon: hidden ? 'eye' : 'eyeOff', label: hidden ? 'Afficher' : 'Masquer', run: () => send({ t: 'app.hide', key, hidden: !hidden }) },
    ]);
  }

  /* ───────── Raccourcis clavier ───────── */
  const KEY_NAMES = /^(ctrl|control|shift|alt|win|space|enter|tab|esc|escape|backspace|up|down|left|right|home|end|pageup|pagedown|insert|delete|playpause|next|prev|stop|volumeup|volumedown|volumemute|printscreen|pause|scrolllock|num[0-9*+\-./]|[a-z0-9]|f([1-9]|1[0-9]|2[0-4]))$/;
  const validCombo = c => { const p = String(c || '').toLowerCase().replace(/\s/g, '').split('+').filter(Boolean); return p.length > 0 && p.length <= 5 && p.every(k => KEY_NAMES.test(k)); };
  const prettyCombo = c => String(c).split('+').map(k => k.length === 1 ? k.toUpperCase() : ({ ctrl: 'Ctrl', shift: 'Maj', alt: 'Alt', win: 'Win', space: 'Espace', enter: 'Entrée', esc: 'Échap', left: '←', right: '→', up: '↑', down: '↓', delete: 'Suppr' }[k] || k.replace(/^f(\d+)$/, 'F$1'))).join(' + ');
  function renderKeys() {
    const g = $('shortcuts');
    g.classList.toggle('editing', S.editKeys);
    $('keysEdit').textContent = S.editKeys ? 'Terminé' : 'Modifier';
    $('keysEdit').classList.toggle('on', S.editKeys);
    g.innerHTML = S.shortcuts.map(k => `<button class="key" type="button" data-id="${esc(k.id)}"><b>${esc(k.name)}</b><kbd>${esc(prettyCombo(k.combo))}</kbd></button>`).join('')
      + (S.editKeys || !S.shortcuts.length ? `<button class="key add" type="button" data-add="1">${Icon('plus')}Ajouter</button>` : '');
    g.querySelectorAll('.key').forEach(b => b.addEventListener('click', () => {
      if (b.dataset.add) { openKeyEditor(null); return; }
      const k = S.shortcuts.find(x => x.id === b.dataset.id); if (!k) return;
      if (S.editKeys) { openKeyEditor(k); return; }
      send({ t: 'shortcut.run', id: k.id }); buzz();
    }));
  }

  /* ───────── Feuilles ───────── */
  function openSheet(html, name) {
    closeMenu();
    const sh = $('sheet');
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
  const item = (o) => `<button class="item${o.cls ? ' ' + o.cls : ''}" type="button" ${o.attrs || ''}>${o.icon ? Icon(o.icon) : ''}<span class="grow"><b>${esc(o.title)}</b>${o.sub ? `<span>${esc(o.sub)}</span>` : ''}</span>${o.right || ''}</button>`;

  // Éditeur de scène
  function openSceneEditor(sc) {
    const d = sc ? JSON.parse(JSON.stringify(sc)) : { id: null, name: '', icon: 'star', fade: 800, items: {} };
    d.items = d.items || {};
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
    const FADES = [[0, 'Instantané'], [500, '0,5 s'], [1000, '1 s'], [2000, '2 s'], [4000, '4 s']];
    const sh = openSheet(`${head(sc ? 'Modifier la scène' : 'Nouvelle scène')}
      <div class="field"><label for="scName">Nom</label><input class="input" id="scName" maxlength="32" value="${esc(d.name)}" placeholder="Ex. : Moment musique"></div>
      <div class="field"><label>Icône</label><div class="icons-pick" id="scIcons">${SCENE_ICONS.map(i => `<button type="button" data-i="${i}" class="${sceneIcon(d.icon) === i ? 'on' : ''}">${Icon(i)}</button>`).join('')}</div></div>
      <div class="field"><label>Transition</label><div class="seg" id="scFade">${FADES.map(([ms, l]) => `<button type="button" class="chip${(d.fade || 0) === ms ? ' on' : ''}" data-ms="${ms}">${l}</button>`).join('')}</div></div>
      <div class="sec"><div class="card-head" style="margin-bottom:10px"><h2>Réglages</h2><button class="link-btn" id="scAdd" type="button">+ Ajouter</button></div><div class="list" id="scItems"></div>
      <button class="btn ghost" id="scCapture" type="button" style="margin-top:12px">${Icon('refresh')}Reprendre l’état actuel du PC</button></div>
      <div class="btn-row">${sc ? `<button class="btn danger" id="scDel" type="button" style="width:auto">${Icon('trash')}</button>` : ''}<button class="btn primary" id="scSave" type="button">Enregistrer</button></div>`, 'scene');
    function rows() {
      const box = sh.querySelector('#scItems');
      box.querySelectorAll('.fader').forEach(dropFader);
      const list = targets();
      if (!list.length) { box.innerHTML = '<div class="item"><span class="grow"><span>Aucun réglage.</span></span></div>'; return; }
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
    sh.querySelectorAll('#scIcons button').forEach(b => b.addEventListener('click', () => { d.icon = b.dataset.i; sh.querySelectorAll('#scIcons button').forEach(x => x.classList.toggle('on', x === b)); }));
    sh.querySelectorAll('#scFade .chip').forEach(b => b.addEventListener('click', () => { d.fade = +b.dataset.ms; sh.querySelectorAll('#scFade .chip').forEach(x => x.classList.toggle('on', x === b)); }));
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
    sh.querySelector('#scSave').addEventListener('click', () => {
      d.name = sh.querySelector('#scName').value.trim() || 'Scène';
      send({ t: 'scene.save', scene: { id: d.id, name: d.name, icon: d.icon, fade: d.fade, items: d.items } });
      closeSheet(); toast('Scène enregistrée');
    });
    const del = sh.querySelector('#scDel');
    if (del) del.addEventListener('click', () => { send({ t: 'scene.delete', id: d.id }); closeSheet(); toast('Scène supprimée'); });
  }

  // Éditeur de raccourci
  let keyCap = null;
  function stopKeyCapture() { if (keyCap) { window.removeEventListener('keydown', keyCap, true); keyCap = null; } }
  function openKeyEditor(k) {
    const sh = openSheet(`${head(k ? 'Modifier le raccourci' : 'Nouveau raccourci')}
      <div class="field"><label for="kName">Nom</label><input class="input" id="kName" maxlength="32" value="${esc(k ? k.name : '')}" placeholder="Ex. : Scène caméra"></div>
      <div class="field"><label for="kCombo">Touches</label><input class="input" id="kCombo" maxlength="60" value="${esc(k ? k.combo : '')}" placeholder="ctrl+alt+1" autocapitalize="off" autocomplete="off" spellcheck="false"></div>
      ${window.matchMedia('(pointer: fine)').matches ? `<button class="btn ghost" id="kRec" type="button" style="margin-top:10px">${Icon('keyboard')}Enregistrer la combinaison</button>` : ''}
      <p class="note">Le PC appuie sur ces touches. Associe la même combinaison dans TikTok LIVE Studio (Paramètres › Raccourcis clavier), OBS ou toute autre appli.</p>
      <div class="btn-row">${k ? `<button class="btn danger" id="kDel" type="button" style="width:auto">${Icon('trash')}</button>` : ''}<button class="btn primary" id="kSave" type="button">Enregistrer</button></div>`, 'key');
    const rec = sh.querySelector('#kRec');
    if (rec) rec.addEventListener('click', () => {
      stopKeyCapture();
      rec.innerHTML = `${Icon('keyboard')}Appuie sur la combinaison…`;
      keyCap = e => {
        e.preventDefault(); e.stopPropagation();
        if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return;
        const parts = [];
        if (e.ctrlKey) parts.push('ctrl'); if (e.altKey) parts.push('alt'); if (e.shiftKey) parts.push('shift'); if (e.metaKey) parts.push('win');
        const code = e.code || '';
        let key = /^Key([A-Z])$/.test(code) ? code.slice(3).toLowerCase() : /^Digit(\d)$/.test(code) ? code.slice(5) : /^Numpad(\d)$/.test(code) ? 'num' + code.slice(6) : /^F\d+$/.test(code) ? code.toLowerCase()
          : ({ ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', Space: 'space', Enter: 'enter', Tab: 'tab', Escape: 'esc', Backspace: 'backspace', Home: 'home', End: 'end', PageUp: 'pageup', PageDown: 'pagedown', Insert: 'insert', Delete: 'delete', Pause: 'pause', ScrollLock: 'scrolllock', NumpadAdd: 'num+', NumpadSubtract: 'num-', NumpadMultiply: 'num*', NumpadDivide: 'num/', NumpadDecimal: 'num.' })[code];
        if (!key) return;
        parts.push(key);
        sh.querySelector('#kCombo').value = parts.join('+');
        rec.innerHTML = `${Icon('keyboard')}Enregistrer la combinaison`;
        stopKeyCapture();
      };
      window.addEventListener('keydown', keyCap, true);
    });
    sh.querySelector('#kSave').addEventListener('click', () => {
      const name = sh.querySelector('#kName').value.trim();
      const combo = sh.querySelector('#kCombo').value.trim().toLowerCase().replace(/\s/g, '');
      if (!name) { toast('Donne un nom au raccourci', 'error'); return; }
      if (!validCombo(combo)) { toast('Combinaison invalide (ex. : ctrl+alt+1)', 'error'); return; }
      send({ t: 'shortcut.save', id: k ? k.id : null, name, combo });
      closeSheet(); toast('Raccourci enregistré');
    });
    const del = sh.querySelector('#kDel');
    if (del) del.addEventListener('click', () => { send({ t: 'shortcut.delete', id: k.id }); closeSheet(); toast('Raccourci supprimé'); });
  }

  // Réglages
  const timeAgo = t => { if (!t) return ''; const s = (Date.now() - t) / 1000; return s < 90 ? 'à l’instant' : s < 3600 ? `il y a ${Math.round(s / 60)} min` : s < 86400 ? `il y a ${Math.round(s / 3600)} h` : `il y a ${Math.round(s / 86400)} j`; };
  async function openSettings() {
    const a = S.audio || {};
    const devList = (list, cur) => (list || []).map(d => item({ cls: cur && cur.id === d.id ? 'sel' : '', attrs: `data-dev="${esc(d.id)}"`, title: d.name, right: Icon('check', 'tick') })).join('') || item({ title: 'Aucun périphérique' });
    let html = head('Réglages');
    if (S.local) html += `<div class="sec" id="pairSec"></div>`;
    html += `<div class="sec"><h2>Sortie audio</h2><div class="list">${devList(a.outs, a.out)}</div></div>`;
    html += `<div class="sec"><h2>Micro</h2><div class="list">${devList(a.ins, a.in)}</div></div>`;
    if (S.mode === 'demo') {
      html += `<div class="sec"><h2>Démo</h2><div class="list">${item({ icon: 'x', title: 'Quitter la démo', attrs: 'id="exitDemo"' })}</div></div>`;
    } else if (!S.local) {
      const t = Link.target || {};
      html += `<div class="sec"><h2>PC</h2><div class="list">${item({ icon: 'monitor', title: S.name || 'PC', sub: t.host })}${Platform.kind !== 'web' || Link.hosts().length > 1 ? item({ icon: 'link', title: 'Changer de PC', attrs: 'id="switchPc"' }) : ''}${item({ icon: 'unlink', title: 'Oublier ce PC', cls: 'danger', attrs: 'id="forgetPc"' })}</div></div>`;
    }
    const prefs = [];
    if (Platform.kind === 'android') prefs.push(item({ icon: 'phone', title: 'Écran toujours allumé', attrs: `id="prefAwake" role="switch" aria-checked="${LS.get('awake', true)}"`, right: '<span class="switch"></span>' }));
    if (S.local && Platform.desktop) {
      const st = await Platform.desktop.settings();
      prefs.push(item({ icon: 'windows', title: 'Lancer au démarrage de Windows', attrs: `id="prefAuto" role="switch" aria-checked="${!!st.autostart}"`, right: '<span class="switch"></span>' }));
      prefs.push(item({ icon: 'monitor', title: 'Garder Onda dans la barre des tâches à la fermeture', sub: 'Les téléphones restent connectés', attrs: `id="prefTray" role="switch" aria-checked="${st.tray !== false}"`, right: '<span class="switch"></span>' }));
    }
    const up = Platform.kind === 'web' ? '' : item({ icon: 'download', title: 'Rechercher une mise à jour', attrs: 'id="checkUpd"', sub: 'Version ' + (window.ONDA_VERSION || '') });
    html += `<div class="sec"><h2>Application</h2><div class="list">${prefs.join('')}${up}${item({ icon: 'wave', title: 'Onda ' + (window.ONDA_VERSION || ''), sub: S.version && S.version !== window.ONDA_VERSION ? 'PC : Onda ' + S.version : '' })}</div></div>`;
    const sh = openSheet(html, 'settings');
    sh.querySelectorAll('[data-dev]').forEach(b => b.addEventListener('click', () => {
      send({ t: 'default', id: b.dataset.dev });
      b.parentNode.querySelectorAll('.item').forEach(x => x.classList.toggle('sel', x === b));
      toast('Périphérique changé');
    }));
    const on = (id, fn) => { const el = sh.querySelector('#' + id); if (el) el.addEventListener('click', () => fn(el)); };
    const flip = el => { const v = el.getAttribute('aria-checked') !== 'true'; el.setAttribute('aria-checked', String(v)); return v; };
    on('prefAwake', el => { const v = flip(el); LS.set('awake', v); Platform.keepAwake(v); });
    on('prefAuto', el => Platform.desktop.setSetting('autostart', flip(el)));
    on('prefTray', el => Platform.desktop.setSetting('tray', flip(el)));
    on('checkUpd', () => { Platform.check(true); });
    on('exitDemo', () => { location.hash = ''; location.reload(); });
    on('switchPc', () => { closeSheet(); Link.close(true); S.everOnline = false; showConnect({ status: 'choose' }); });
    on('forgetPc', () => {
      if (!confirm('Oublier ce PC ? Il faudra le réappairer avec un nouveau code.')) return;
      send({ t: 'forget' });
      if (Link.info) Link.forget(Link.info.id);
      closeSheet(); Link.close(true); S.everOnline = false; showConnect({ status: 'choose' });
    });
    if (S.local) renderPair();
  }
  function renderPair() {
    const box = document.querySelector('#sheet #pairSec');
    if (!box) return;
    const p = S.pair;
    if (!p) { box.innerHTML = '<h2>Appairer un téléphone</h2><div class="list">' + item({ title: 'Chargement…' }) + '</div>'; return; }
    box.innerHTML = `<h2>Appairer un téléphone</h2>
      <div class="pair"><div class="qr">${p.qr || ''}</div><div><div class="code">${esc(p.code)}</div><div class="pair-url">${esc(p.url.replace(/#.*$/, ''))}</div><button class="mini" id="pairRenew" type="button">${Icon('refresh')}Nouveau code</button></div></div>
      <p class="note">Scanne le QR code avec l’appareil photo du téléphone ou dans l’appli Onda Android. Le téléphone doit être sur le même Wi-Fi. Si rien ne répond, autorise Onda dans le pare-feu Windows (réseau privé).</p>
      ${p.devices.length ? `<div class="list" style="margin-top:12px">${p.devices.map(d => item({ icon: 'phone', title: d.name, sub: d.online ? 'Connecté' : 'Vu ' + timeAgo(d.seen), right: `<span class="mini red" data-revoke="${esc(d.id)}">Retirer</span>` })).join('')}</div>` : ''}`;
    const r = box.querySelector('#pairRenew'); if (r) r.addEventListener('click', () => send({ t: 'pair.renew' }));
    box.querySelectorAll('[data-revoke]').forEach(b => b.addEventListener('click', e => { e.stopPropagation(); send({ t: 'device.revoke', id: b.dataset.revoke }); }));
  }

  /* ───────── Messages de l'agent ───────── */
  function onMessage(m) {
    switch (m.t) {
      case 'state': {
        const firstApps = !S.audio;
        S.audio = m.audio; S.media = m.media; S.scenes = m.scenes || []; S.shortcuts = m.shortcuts || [];
        S.music = m.music || []; S.hidden = m.hidden || []; S.order = m.order || []; S.name = m.name || ''; S.version = m.version; S.engine = m.engine;
        $('pcName').textContent = S.name;
        renderMic(); renderOut(); renderMedia(); renderApps();
        if (firstApps || sceneSig() !== renderScenes.sig) { renderScenes.sig = sceneSig(); renderScenes(); }
        if (keySig() !== renderKeys.sig) { renderKeys.sig = keySig(); renderKeys(); }
        if (m.engine && m.engine !== 'ok' && m.engine !== 'starting' && !S.engineWarned) { S.engineWarned = true; toast('Moteur audio du PC indisponible', 'error'); }
        break;
      }
      case 'lv': S.lv = m; break;
      case 'icons': Object.assign(S.icons, m.icons); appEls.forEach((el, k) => { const a = ((S.audio && S.audio.apps) || []).find(x => x.key === k); if (a) updateRow(el, a); }); break;
      case 'cover': S.covers[m.id] = m.data; renderMedia(); break;
      case 'scene': setActiveScene(m.id, false); break;
      case 'toast': toast(m.text, m.kind); break;
      case 'pair': {
        const before = S.pair ? S.pair.devices.length : null;
        S.pair = m;
        if (before != null && m.devices.length > before) toast('Nouvel appareil appairé : ' + m.devices[m.devices.length - 1].name);
        renderPair();
        break;
      }
    }
  }
  const sceneSig = () => JSON.stringify(S.scenes.map(s => [s.id, s.name, s.icon]));
  const keySig = () => JSON.stringify(S.shortcuts);

  /* ───────── Affichage console / connexion ───────── */
  function showConsole() {
    $('app').classList.remove('booting');
    $('connect').hidden = true;
    $('console').hidden = false;
    $('tabs').hidden = false;
    $('btnSettings').hidden = false;
    $('pcChip').hidden = false;
    $('offline').hidden = true;
    $('console').classList.remove('stale');
    $('pcChip').className = 'pc on';
    if (Platform.kind === 'android') Platform.keepAwake(LS.get('awake', true));
    else Platform.keepAwake(true);
    send({ t: 'meters', on: !document.hidden });
  }

  function showConnect(st) {
    $('app').classList.remove('booting');
    closeSheet();
    $('console').hidden = true; $('tabs').hidden = true; $('btnSettings').hidden = true; $('pcChip').hidden = true; $('offline').hidden = true;
    const c = $('connect');
    c.hidden = false;
    const hero = (title, sub) => `<div class="c-hero"><div class="c-logo">${Icon('wave')}</div><h1>${esc(title)}</h1>${sub ? `<p>${esc(sub)}</p>` : ''}</div>`;
    const err = st.error ? esc(st.error) : '';

    if (st.status === 'connecting') {
      c.innerHTML = hero('Onda', 'Connexion à ' + (st.name || 'ton PC') + '…') + '<div class="progress"><i style="width:60%;animation:none"></i></div>';
      return;
    }
    if (Platform.hosted) {
      c.innerHTML = hero('Onda', 'La télécommande audio de tes lives') + `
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
      // Télécommande servie par le PC : il suffit du code à 6 chiffres
      c.innerHTML = hero(st.name || 'Onda', 'Entre le code affiché dans Onda sur le PC') + `
        <div class="c-block"><div class="code-boxes" id="codeBoxes">${'<input inputmode="numeric" maxlength="1" autocomplete="one-time-code">'.repeat(6)}</div><div class="err" id="codeErr">${err}</div>
        <button class="btn primary" id="pairGo" type="button" style="margin-top:8px">Connecter</button></div>`;
      wireCode(code => Link.connect({ host: location.host, code }));
      return;
    }
    // Android (ou Windows sans agent local)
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
      if (!found.length) list.innerHTML = item({ title: 'Aucun PC trouvé', sub: 'Onda doit être ouvert sur le PC, sur le même Wi-Fi' });
    });
    wireCode(code => { const host = $('hostIn').value.trim(); if (!host) { $('codeErr').textContent = 'Entre l’adresse du PC'; return; } Link.connect({ host, code }); });
  }

  function wireCode(go) {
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
    function submit() { const v = val(); if (!/^\d{6}$/.test(v)) { $('codeErr').textContent = 'Le code fait 6 chiffres'; return; } $('codeErr').textContent = ''; go(v); }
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

  /* ───────── Démarrage ───────── */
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
    // Android : dernier PC appairé
    setTimeout(() => Platform.check(false), 6000);
    const last = Link.hosts().find(h => h.token);
    if (last) Link.connect({ host: last.host, token: last.token });
    else showConnect({ status: 'choose' });
  }
  boot();
})();
