/* Onda — mode démo : un PC simulé qui répond comme l'agent, pour essayer l'interface sans PC. */
(function () {
  'use strict';
  function svgIcon(bg, fg, letter) {
    const s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="${bg}"/><text x="32" y="42" font-family="Arial" font-weight="700" font-size="30" text-anchor="middle" fill="${fg}">${letter}</text></svg>`;
    return 'data:image/svg+xml,' + encodeURIComponent(s);
  }
  function coverArt(c1, c2) {
    const s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs><rect width="200" height="200" fill="url(#g)"/><circle cx="140" cy="60" r="38" fill="#fff" opacity=".18"/><path d="M0 150 C50 120 90 180 200 130 L200 200 L0 200Z" fill="#000" opacity=".25"/></svg>`;
    return 'data:image/svg+xml,' + encodeURIComponent(s);
  }
  const BUILTINS = {
    applause: ['Applaudissements', 'clap', 'amber'], airhorn: ['Klaxon', 'horn', 'red'], drumroll: ['Roulement', 'drum', 'violet'], rimshot: ['Ba-dum-tss', 'drum', 'pink'],
    ding: ['Ding', 'bell', 'aqua'], win: ['Victoire', 'trophy', 'lime'], fail: ['Raté', 'down', 'slate'], whoosh: ['Whoosh', 'wind', 'blue'], countdown: ['Décompte', 'timer', 'aqua'],
    buzzer: ['Buzzer', 'x', 'red'], pop: ['Pop', 'bubble', 'pink'], suspense: ['Suspense', 'moon', 'violet'], cash: ['Caisse', 'coin', 'lime'], heartbeat: ['Battements', 'heart', 'red'], sparkle: ['Magie', 'sparkle', 'blue'],
  };
  const LEN = { applause: 3.6, airhorn: 1.8, drumroll: 4.5, rimshot: 1.8, ding: 2.4, win: 1.6, fail: 2.6, whoosh: 1, countdown: 3.8, buzzer: 1, pop: .3, suspense: 4.6, cash: 1.4, heartbeat: 3.6, sparkle: 1.7 };
  const builtin = k => ({ id: 'b-' + k, name: BUILTINS[k][0], icon: BUILTINS[k][1], color: BUILTINS[k][2], builtin: k, vol: 1, loop: false, hotkey: '' });

  function start(onMessage) {
    const st = {
      out: { id: 'o1', name: 'Haut-parleurs (Casque gaming)', vol: 0.62, mute: false },
      in: { id: 'i1', name: 'Microphone (USB)', vol: 0.85, mute: false },
      outs: [{ id: 'o1', name: 'Haut-parleurs (Casque gaming)' }, { id: 'o2', name: 'Écran (NVIDIA High Definition Audio)' }],
      ins: [{ id: 'i1', name: 'Microphone (USB)' }, { id: 'i2', name: 'Microphone (Webcam)' }],
      apps: [
        { key: 'tiktok live studio.exe', name: 'TikTok LIVE Studio', vol: 1, mute: false, active: true },
        { key: 'spotify.exe', name: 'Spotify', vol: 0.34, mute: false, active: true },
        { key: 'discord.exe', name: 'Discord', vol: 0.8, mute: false, active: true },
        { key: 'chrome.exe', name: 'Google Chrome', vol: 1, mute: false, active: false },
        { key: '#system', name: 'Sons système', vol: 0.5, mute: false, active: false, sys: true },
      ],
    };
    const tracks = [['Nuit d’été', 'Lofi Café', 184, '#ff7a59', '#6d5dfc'], ['Ondes douces', 'Chill Room', 213, '#2de2c5', '#3b6dff'], ['Retour au calme', 'Studio 7', 167, '#ffb547', '#ff4466']];
    let ti = 0;
    const media = { current: 'Spotify.exe', at: Date.now(), sessions: [{ app: 'Spotify.exe', name: 'Spotify', title: tracks[0][0], artist: tracks[0][1], status: 'playing', cover: 'c0', prev: true, next: true, pos: 42, dur: tracks[0][2], seek: true, shuffle: false, repeat: 'none' }] };
    let scenes = [
      { id: 'start', name: 'Début de live', icon: 'live', color: 'red', fade: 800, items: { in: { mute: false }, music: { v: 0.3 } }, extra: { live: 'start' } },
      { id: 'talk', name: 'Discussion', icon: 'talk', color: 'aqua', fade: 800, items: { in: { mute: false }, music: { v: 0.12 } } },
      { id: 'pause', name: 'Pause', icon: 'coffee', color: 'amber', fade: 1200, items: { in: { mute: true }, music: { v: 0.7 } } },
      { id: 'end', name: 'Fin du live', icon: 'flag', color: 'violet', fade: 1500, items: { in: { mute: true }, music: { v: 0.5 } }, extra: { live: 'stop' } },
    ];
    let macros = [
      { id: 'm1', name: 'Intro du live', icon: 'sparkle', color: 'violet', steps: [{ t: 'scene', id: 'start' }, { t: 'sound', id: 'b-drumroll' }, { t: 'wait', ms: 2000 }, { t: 'tts', text: 'Bienvenue dans le live !' }] },
      { id: 'm2', name: 'Scène caméra', icon: 'cam', color: 'blue', steps: [{ t: 'keys', combo: 'ctrl+alt+1' }] },
      { id: 'm3', name: 'Merci pour le cadeau', icon: 'gift', color: 'pink', steps: [{ t: 'sound', id: 'b-win' }, { t: 'tts', text: 'Merci pour le cadeau !' }] },
    ];
    let sounds = ['applause', 'airhorn', 'drumroll', 'rimshot', 'ding', 'win', 'fail', 'whoosh', 'countdown'].map(builtin);
    let music = ['spotify.exe'], hidden = [], order = [], pins = ['sound:b-applause', 'sound:b-airhorn', 'macro:m3', 'sound:b-win'];
    const duck = { on: true, amount: 0.25, threshold: -36, release: 900 };
    const limit = { out: 1 };
    const live = { start: Date.now() - 1000 * 60 * 23 - 17000, last: 0 };
    let timer = { end: null, total: 0, label: '' };
    let soundVol = 0.8, panic = null, solo = null, ducked = null, undo = false;
    const tts = { voice: '', rate: 1, vol: 1 };
    const playing = new Map();
    const fades = [];
    const emit = m => setTimeout(() => onMessage(JSON.parse(JSON.stringify(m))), 0);
    const view = () => Object.assign({}, st, { apps: st.apps.map(a => (ducked && a.key in ducked ? Object.assign({}, a, { vol: ducked[a.key], ducked: true }) : a)) });
    const snapshot = () => emit({
      t: 'state', name: 'PC de démo', version: window.ONDA_VERSION, now: Date.now(), engine: 'ok', audio: view(), media, scenes, macros, sounds,
      builtins: Object.entries(BUILTINS).map(([k, b]) => ({ kind: k, name: b[0], icon: b[1], color: b[2] })), playing: [...playing.keys()], player: true,
      voices: [{ name: 'Microsoft Denise', lang: 'fr-FR' }, { name: 'Microsoft Henri', lang: 'fr-FR' }], music, hidden, order, pins,
      duck: Object.assign({}, duck, { active: !!ducked }), limit, live, timer, soundVol, tts, hotkeys: {}, hotkeyErrors: [], panic: !!panic, solo: solo ? solo.key : null, undo,
    });
    const find = t => t === 'out' ? st.out : t === 'in' ? st.in : st.apps.find(a => 'app:' + a.key === t);
    emit({ t: 'auth', ok: true, local: false });
    snapshot();
    emit({ t: 'icons', icons: { 'tiktok live studio.exe': svgIcon('#111', '#ff3b5c', 'T'), 'spotify.exe': svgIcon('#1db954', '#071', '♫'), 'discord.exe': svgIcon('#5865f2', '#fff', 'D'), 'chrome.exe': svgIcon('#fff', '#4285f4', 'C') } });
    tracks.forEach((t, i) => emit({ t: 'cover', id: 'c' + i, data: coverArt(t[3], t[4]) }));

    let talk = 0;
    const lvTimer = setInterval(() => {
      const t = Date.now() / 1000;
      const a = {};
      const playingMusic = media.sessions[0].status === 'playing';
      st.apps.forEach((app, i) => { a[app.key] = app.active && !app.mute ? Math.max(0, (Math.sin(t * (2 + i) + i) * .5 + .5) * app.vol * (playingMusic || i !== 1 ? .8 : 0)) : 0; });
      Object.keys(a).forEach(k => { if (playing.size && k === 'tiktok live studio.exe') a[k] = Math.max(a[k], .9); });
      const speaking = Math.sin(t * .5) > -.2;
      const voice = st.in.mute ? 0 : (speaking ? Math.max(0.004, Math.abs(Math.sin(t * 7) * Math.sin(t * 1.3))) * st.in.vol * .9 : 0.003);
      onMessage({ t: 'lv', o: st.out.mute ? 0 : Math.max(...Object.values(a)) * st.out.vol, i: voice, a });
      // ducking simulé
      const db = voice > 0 ? 20 * Math.log10(voice) : -100;
      if (duck.on && !st.in.mute && db > duck.threshold) { talk = Date.now(); if (!ducked) { ducked = {}; st.apps.filter(x => music.includes(x.key)).forEach(x => { ducked[x.key] = x.vol; fades.push({ target: 'app:' + x.key, from: x.vol, to: x.vol * duck.amount, t0: Date.now(), ms: 220 }); }); snapshot(); } }
      else if (ducked && Date.now() - talk > duck.release) { Object.entries(ducked).forEach(([k, v]) => fades.push({ target: 'app:' + k, from: find('app:' + k).vol, to: v, t0: Date.now(), ms: 900 })); ducked = null; snapshot(); }
      const now = Date.now();
      let changed = false;
      for (let i = fades.length - 1; i >= 0; i--) {
        const f = fades[i], k = Math.min(1, (now - f.t0) / f.ms), o = find(f.target);
        if (o) { o.vol = f.from + (f.to - f.from) * k; changed = true; }
        if (k >= 1) fades.splice(i, 1);
      }
      if (changed) snapshot();
    }, 50);
    const mediaTimer = setInterval(() => {
      const s = media.sessions[0];
      if (s.status === 'playing') { s.pos += (Date.now() - media.at) / 1000; if (s.pos >= s.dur) { next(1); return; } }
      media.at = Date.now();
    }, 1000);
    function next(dir) {
      const s = media.sessions[0];
      ti = (ti + dir + tracks.length) % tracks.length;
      Object.assign(s, { title: tracks[ti][0], artist: tracks[ti][1], dur: tracks[ti][2], cover: 'c' + ti, pos: 0, status: 'playing' });
      media.at = Date.now(); snapshot();
    }
    function play(id) {
      const s = sounds.find(x => x.id === id); if (!s || panic) return;
      if (playing.has(id)) { clearTimeout(playing.get(id)); playing.delete(id); if (s.loop) { snapshot(); return; } }
      playing.set(id, setTimeout(() => { playing.delete(id); snapshot(); }, (LEN[s.builtin] || 3) * 1000 * (s.loop ? 4 : 1)));
      snapshot();
    }
    function stopAll() { playing.forEach(t => clearTimeout(t)); playing.clear(); snapshot(); }
    function applyScene(sc) {
      undo = true;
      const it = sc.items || {};
      const apply = (target, v) => { const x = find(target); if (!x || !v) return; if (typeof v.mute === 'boolean') x.mute = v.mute; if (v.v != null) fades.push({ target, from: x.vol, to: v.v, t0: Date.now(), ms: sc.fade || 1 }); };
      apply('out', it.out); apply('in', it.in);
      if (it.music) music.forEach(k => apply('app:' + k, it.music));
      if (it.apps) Object.entries(it.apps).forEach(([k, v]) => apply('app:' + k, v));
      const x = sc.extra || {};
      if (x.live === 'start' && !live.start) live.start = Date.now();
      if (x.live === 'stop' && live.start) { live.last = Date.now() - live.start; live.start = null; }
      if (x.sound) play(x.sound);
      emit({ t: 'scene', id: sc.id }); snapshot();
    }
    function runMacro(id) {
      const mc = macros.find(x => x.id === id); if (!mc) return;
      emit({ t: 'macro', id, running: true });
      let delay = 0;
      mc.steps.forEach(s => {
        if (s.t === 'wait') { delay += s.ms; return; }
        setTimeout(() => {
          if (s.t === 'sound') play(s.id);
          if (s.t === 'scene') { const sc = scenes.find(x => x.id === s.id); if (sc) applyScene(sc); }
          if (s.t === 'tts') emit({ t: 'toast', kind: 'ok', text: '🔊 « ' + s.text + ' »' });
          if (s.t === 'keys') emit({ t: 'toast', kind: 'ok', text: 'Touches envoyées' });
          if (s.t === 'mic') { st.in.mute = s.v === 'off' ? true : s.v === 'on' ? false : !st.in.mute; snapshot(); }
        }, delay);
        delay += 60;
      });
      setTimeout(() => emit({ t: 'macro', id, running: false }), delay + 300);
    }
    function send(m) {
      const o = find(m.target);
      switch (m.t) {
        case 'vol': if (o) { let v = Math.max(0, Math.min(1, m.v)); if (m.target === 'out') v = Math.min(v, limit.out); if (ducked && m.target.slice(4) in ducked) { ducked[m.target.slice(4)] = v; v *= duck.amount; } o.vol = v; snapshot(); } break;
        case 'mute': if (o) { o.mute = typeof m.v === 'boolean' ? m.v : !o.mute; snapshot(); } break;
        case 'default': { const d = st.outs.find(x => x.id === m.id) || st.ins.find(x => x.id === m.id); if (d) { if (st.outs.includes(d)) st.out = Object.assign({}, st.out, d); else st.in = Object.assign({}, st.in, d); snapshot(); } break; }
        case 'media': {
          const s = media.sessions[0];
          if (m.a === 'next' || m.a === 'prev') next(m.a === 'next' ? 1 : -1);
          else if (m.a === 'seek') { s.pos = m.pos; media.at = Date.now(); snapshot(); }
          else if (m.a === 'shuffle') { s.shuffle = !s.shuffle; snapshot(); }
          else if (m.a === 'repeat') { s.repeat = s.repeat === 'none' ? 'list' : s.repeat === 'list' ? 'track' : 'none'; snapshot(); }
          else { s.status = s.status === 'playing' ? 'paused' : 'playing'; media.at = Date.now(); snapshot(); }
          break;
        }
        case 'scene.apply': { const sc = scenes.find(x => x.id === m.id); if (sc) applyScene(sc); break; }
        case 'undo': undo = false; snapshot(); break;
        case 'scene.save': {
          const s = m.scene || {};
          let sc = scenes.find(x => x.id === s.id);
          if (!sc) { sc = { id: 's' + Date.now(), icon: 'star', fade: 800, items: {} }; scenes.push(sc); }
          ['name', 'icon', 'color', 'fade', 'extra'].forEach(k => { if (s[k] != null) sc[k] = s[k]; });
          if (s.items) sc.items = s.items;
          snapshot(); break;
        }
        case 'scene.delete': scenes = scenes.filter(x => x.id !== m.id); snapshot(); break;
        case 'macro.save': { const s = m.macro; let mc = macros.find(x => x.id === s.id); if (!mc) { mc = { id: 'm' + Date.now() }; macros.push(mc); } Object.assign(mc, { name: s.name, icon: s.icon, color: s.color, steps: s.steps }); snapshot(); break; }
        case 'macro.delete': macros = macros.filter(x => x.id !== m.id); pins = pins.filter(p => p !== 'macro:' + m.id); snapshot(); break;
        case 'macro.run': runMacro(m.id); break;
        case 'sound.play': play(m.id); break;
        case 'sound.stop': if (m.id) { clearTimeout(playing.get(m.id)); playing.delete(m.id); snapshot(); } else stopAll(); break;
        case 'sound.add': { const s = builtin(m.kind); if (sounds.some(x => x.id === s.id)) s.id += '-' + Date.now(); sounds.push(s); snapshot(); break; }
        case 'sound.upload': sounds.push({ id: 'f' + Date.now(), name: m.name || 'Son', icon: 'music', color: 'blue', vol: 1, loop: false, hotkey: '' }); snapshot(); break;
        case 'sound.save': { const x = sounds.find(z => z.id === m.sound.id); if (x) { ['name', 'icon', 'color', 'vol', 'loop'].forEach(k => { if (m.sound[k] != null) x[k] = m.sound[k]; }); snapshot(); } break; }
        case 'sound.delete': sounds = sounds.filter(z => z.id !== m.id); pins = pins.filter(p => p !== 'sound:' + m.id); snapshot(); break;
        case 'sound.vol': soundVol = m.v; snapshot(); break;
        case 'tts.say': emit({ t: 'toast', kind: 'ok', text: '🔊 « ' + m.text + ' »' }); break;
        case 'tts.set': ['voice', 'rate', 'vol'].forEach(k => { if (m[k] != null) tts[k] = m[k]; }); snapshot(); break;
        case 'pin.toggle': pins = pins.includes(m.pin) ? pins.filter(x => x !== m.pin) : pins.concat(m.pin).slice(-8); snapshot(); break;
        case 'panic': {
          const on = typeof m.v === 'boolean' ? m.v : !panic;
          if (on && !panic) { panic = { in: st.in.mute, apps: {} }; st.apps.forEach(a => { if (!a.sys) { panic.apps[a.key] = a.mute; a.mute = true; } }); st.in.mute = true; stopAll(); emit({ t: 'toast', kind: 'error', text: 'Coupure d’urgence : micro et sons coupés' }); }
          else if (!on && panic) { st.apps.forEach(a => { if (a.key in panic.apps) a.mute = panic.apps[a.key]; }); st.in.mute = panic.in; panic = null; emit({ t: 'toast', kind: 'ok', text: 'Son rétabli' }); }
          snapshot(); break;
        }
        case 'solo': {
          if (solo) { const prev = solo; st.apps.forEach(a => { if (a.key in prev.apps) a.mute = prev.apps[a.key]; }); solo = null; if (prev.key === m.key) { snapshot(); break; } }
          const keep = {}; st.apps.forEach(a => { if (!a.sys) { keep[a.key] = a.mute; a.mute = a.key !== m.key; } });
          solo = { key: m.key, apps: keep }; snapshot(); break;
        }
        case 'duck': ['on', 'amount', 'threshold', 'release'].forEach(k => { if (m[k] != null) duck[k] = m[k]; }); snapshot(); break;
        case 'limit': limit.out = m.out; if (st.out.vol > limit.out) st.out.vol = limit.out; snapshot(); break;
        case 'live.start': if (!live.start) live.start = Date.now(); snapshot(); break;
        case 'live.stop': if (live.start) { live.last = Date.now() - live.start; live.start = null; } snapshot(); break;
        case 'timer.start': timer = { end: Date.now() + m.sec * 1000, total: m.sec * 1000, label: m.label || '' }; clearTimeout(timer._t); setTimeout(() => { if (timer.end && timer.end <= Date.now() + 50) { timer = { end: null }; emit({ t: 'alarm', text: 'Minuteur terminé' }); snapshot(); } }, m.sec * 1000); snapshot(); break;
        case 'timer.cancel': timer = { end: null, total: 0, label: '' }; snapshot(); break;
        case 'music.toggle': music = music.includes(m.key) ? music.filter(k => k !== m.key) : music.concat(m.key); snapshot(); break;
        case 'app.hide': hidden = m.hidden ? hidden.concat(m.key) : hidden.filter(k => k !== m.key); snapshot(); break;
        case 'app.order': order = m.order; snapshot(); break;
      }
      return true;
    }
    return { send, stop() { clearInterval(lvTimer); clearInterval(mediaTimer); } };
  }
  window.Demo = { start };
})();
