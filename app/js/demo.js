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
  let uidN = 0;
  const uid = () => 'd' + (++uidN).toString(36) + Math.random().toString(36).slice(2, 5);
  function defaultDeck() {
    const k = (label, icon, color, steps, extra) => Object.assign({ id: uid(), label, icon, color, size: '1', steps, hold: [] }, extra || {});
    const snd = ['applause', 'airhorn', 'drumroll', 'rimshot', 'ding', 'win', 'fail', 'whoosh', 'countdown'].map(kd => k(BUILTINS[kd][0], BUILTINS[kd][1], BUILTINS[kd][2], [{ t: 'sound', id: 'b-' + kd }]));
    return { cols: 0, profiles: [
      { id: 'live', name: 'Live', icon: 'live', pages: [
        { id: 'main', name: 'Principal', keys: [
          k('Micro', 'mic', 'aqua', [{ t: 'mic', v: 'toggle' }], { size: 'w' }),
          k('Coupure', 'shield', 'red', [{ t: 'panic', v: 'toggle' }]),
          k('Chrono', 'clock', 'red', [{ t: 'live', a: 'toggle' }]),
          k('Ducking', 'duck', 'blue', [{ t: 'duck', v: 'toggle' }]),
          k('Lecture', 'play', 'violet', [{ t: 'media', a: 'toggle' }], { hold: [{ t: 'media', a: 'next' }] }),
          k('Musique +', 'volUp', 'violet', [{ t: 'volStep', target: 'music', d: 0.1 }]),
          k('Musique −', 'volDown', 'violet', [{ t: 'volStep', target: 'music', d: -0.1 }]),
          k('Début', 'live', 'red', [{ t: 'scene', id: 'start' }]),
          k('Discussion', 'talk', 'aqua', [{ t: 'scene', id: 'talk' }]),
          k('Pause', 'coffee', 'amber', [{ t: 'scene', id: 'pause' }, { t: 'overlay', text: 'Petite pause, je reviens vite !', ms: 0 }]),
          k('Fin', 'flag', 'violet', [{ t: 'scene', id: 'end' }], { confirm: true }),
          k('Applaudir', 'clap', 'amber', [{ t: 'sound', id: 'b-applause' }]),
          k('Merci !', 'gift', 'pink', [{ t: 'sound', id: 'b-win' }, { t: 'counter', id: 'gifts', op: 'inc', n: 1 }, { t: 'tts', text: 'Merci pour le cadeau !' }]),
          k('Hasard', 'dice', 'lime', [{ t: 'randomSound', ids: [] }]),
          k('Sons', 'folder', 'pink', [{ t: 'page', id: 'sounds' }]),
          k('TikTok', 'live', 'pink', [{ t: 'page', id: 'tiktok' }]),
        ] },
        { id: 'sounds', name: 'Sons', keys: [k('Retour', 'back', 'slate', [{ t: 'page', id: 'back' }])].concat(snd, [k('Stop', 'stop', 'red', [{ t: 'stopSounds' }])]) },
        { id: 'tiktok', name: 'TikTok', keys: [
          k('Retour', 'back', 'slate', [{ t: 'page', id: 'back' }]),
          k('Démarrer le LIVE', 'live', 'red', [{ t: 'tiktok', a: 'start' }], { confirm: true }),
          k('Arrêter le LIVE', 'flag', 'violet', [{ t: 'tiktok', a: 'stop' }], { confirm: true }),
          k('Scène 1', 'layers', 'aqua', [{ t: 'tiktok', a: 'scene', i: 0 }]),
          k('Scène 2', 'layers', 'blue', [{ t: 'tiktok', a: 'scene', i: 1 }]),
          k('Temps fort', 'star', 'amber', [{ t: 'tiktok', a: 'highlight' }]),
          k('Saluer', 'wave', 'pink', [{ t: 'tiktok', a: 'wave' }]),
          k('Sondage', 'chat', 'lime', [{ t: 'tiktok', a: 'pollQuick' }], { hold: [{ t: 'tiktok', a: 'pollText' }] }),
          k('Chat', 'bubble', 'blue', [{ t: 'tiktok', a: 'chat' }]),
          k('Caméra', 'cam', 'aqua', [{ t: 'tiktok', a: 'camera' }]),
          k('Devinette', 'dice', 'violet', [{ t: 'tiktok', a: 'guessQuick' }], { hold: [{ t: 'tiktok', a: 'guess' }] }),
          k('Coffre', 'gift', 'amber', [{ t: 'tiktok', a: 'treasure' }]),
          k('Enregistrer', 'rec', 'red', [{ t: 'tiktok', a: 'record' }]),
          k('Galerie', 'film', 'slate', [{ t: 'tiktok', a: 'gallery' }]),
        ] },
      ] },
      { id: 'gaming', name: 'Gaming', icon: 'game', pages: [{ id: 'g1', name: 'Jeu', keys: [
        k('Morts', 'skull', 'red', [{ t: 'counter', id: 'deaths', op: 'inc', n: 1 }], { hold: [{ t: 'counter', id: 'deaths', op: 'reset' }] }),
        k('GG', 'trophy', 'lime', [{ t: 'sound', id: 'b-win' }, { t: 'overlay', text: 'GG !', ms: 4000 }]),
        k('Raté', 'down', 'slate', [{ t: 'sound', id: 'b-fail' }]),
        k('Temps fort', 'star', 'blue', [{ t: 'tiktok', a: 'highlight' }]),
        k('Discord', 'speakerOff', 'violet', [{ t: 'mute', target: 'app:discord.exe', v: 'toggle' }]),
        k('Rappel', 'chat', 'pink', [{ t: 'text', text: 'Abonnez-vous ❤' }]),
      ] }] },
    ] };
  }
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
    let deck = defaultDeck();
    let counters = [{ id: 'gifts', name: 'Cadeaux', v: 37, goal: 50, icon: 'gift', color: 'pink', show: true }, { id: 'deaths', name: 'Morts', v: 3, goal: 0, icon: 'skull', color: 'red', show: true }];
    let autos = [
      { id: 'a1', name: 'Rappel abonnement', on: true, trig: { t: 'every', min: 15, liveOnly: true }, steps: [{ t: 'tts', text: 'Pense à t’abonner si le live te plaît !' }, { t: 'overlay', text: 'Abonne-toi si le live te plaît ❤', ms: 8000 }] },
      { id: 'a2', name: 'Fin du minuteur', on: true, trig: { t: 'timerEnd' }, steps: [{ t: 'sound', id: 'b-ding' }] },
      { id: 'a3', name: 'Objectif cadeaux', on: true, trig: { t: 'counter', id: 'gifts', at: 50, repeat: false }, steps: [{ t: 'sound', id: 'b-applause' }, { t: 'overlay', text: 'Objectif atteint, merci ! 🎉', ms: 10000 }] },
    ];
    let banner = null, bannerT = null;
    const tiktok = { found: true, global: true, link: true, live: 0, cur: 'Écran + caméra',
      direct: ['start', 'stop', 'pause', 'scene', 'camera', 'pollQuick', 'pollGift', 'pollText', 'highlight', 'gallery', 'wave', 'mic', 'speaker', 'record', 'treasure', 'guess', 'wishes', 'goal', 'cohost', 'multiguest', 'goodybag'],
      acts: { start: 'ctrl+alt+l', stop: 'ctrl+alt+k', highlight: 'ctrl+h', wave: 'alt+h', pollQuick: 'ctrl+alt+q', pollText: 'ctrl+alt+t', chat: 'ctrl+alt+o', chatZoom: null, chatInput: null, activity: null, camera: 'ctrl+alt+v', mic: null, speaker: null, record: null, gallery: 'ctrl+g', treasure: null, guess: 'ctrl+alt+g', guessQuick: 'ctrl+alt+c', wishes: null, alert: null },
      suggest: { gallery: 'ctrl+g', start: 'ctrl+alt+l', stop: 'ctrl+alt+k', camera: 'ctrl+alt+v', mic: 'ctrl+alt+m', speaker: 'ctrl+alt+s', record: 'ctrl+alt+r', treasure: 'ctrl+alt+b', wishes: 'ctrl+alt+w', alert: 'ctrl+alt+x', chatZoom: 'ctrl+alt+z', chatInput: 'ctrl+alt+i', activity: 'ctrl+alt+a' },
      scenes: [{ name: 'Écran + caméra', orientation: 'vertical', combo: 'ctrl+alt+num1', suggest: 'ctrl+alt+num1' }, { name: 'Jeu', orientation: 'vertical', combo: 'ctrl+alt+num2', suggest: 'ctrl+alt+num2' }, { name: 'Discussion', orientation: 'vertical', combo: null, suggest: 'ctrl+alt+num3' }] };
    const TTL = { start: 'Démarrer le LIVE', stop: 'Arrêter le LIVE', highlight: 'Temps fort', wave: 'Saluer', pollQuick: 'Sondage rapide', pollText: 'Sondage texte', chat: 'Chat', camera: 'Caméra', record: 'Enregistrement', gallery: 'Galerie', treasure: 'Coffre au trésor', guess: 'Jeu de devinettes', guessQuick: 'Devinette', wishes: 'Vœux', alert: 'Alerte', mic: 'Micro LIVE Studio', speaker: 'Sortie LIVE Studio', chatZoom: 'Zoom du chat', chatInput: 'Commentaire', activity: 'Activité', pause: 'Pause', pollGift: 'Vote avec cadeau', goal: 'Objectif', cohost: 'Co-animation', multiguest: 'Multi-invités', goodybag: 'Sac de cadeaux' };
    const obs = { on: false, host: '127.0.0.1', port: 4455, hasPass: true, status: 'off', error: '', scene: 'Caméra', scenes: ['Caméra', 'Jeu', 'Discussion', 'Pause'], streaming: false, recording: false, recPaused: false, replay: true, vcam: false, inputs: ['Micro', 'Son du bureau', 'Discord'], muted: [] };
    const playing = new Map();
    const fades = [];
    const emit = m => setTimeout(() => onMessage(JSON.parse(JSON.stringify(m))), 0);
    const view = () => Object.assign({}, st, { apps: st.apps.map(a => (ducked && a.key in ducked ? Object.assign({}, a, { vol: ducked[a.key], ducked: true }) : a)) });
    const snapshot = () => emit({
      t: 'state', name: 'PC de démo', version: window.ONDA_VERSION, now: Date.now(), engine: 'ok', audio: view(), media, scenes, macros, sounds,
      builtins: Object.entries(BUILTINS).map(([k, b]) => ({ kind: k, name: b[0], icon: b[1], color: b[2] })), playing: [...playing.keys()], player: true,
      voices: [{ name: 'Microsoft Denise', lang: 'fr-FR' }, { name: 'Microsoft Henri', lang: 'fr-FR' }], music, hidden, order, pins,
      duck: Object.assign({}, duck, { active: !!ducked }), limit, live, timer, soundVol, tts, hotkeys: {}, hotkeyErrors: [], panic: !!panic, solo: solo ? solo.key : null, undo, counters, autos, banner, obs, tiktok,
    });
    const find = t => t === 'out' ? st.out : t === 'in' ? st.in : st.apps.find(a => 'app:' + a.key === t);
    emit({ t: 'auth', ok: true, local: false });
    snapshot();
    const sendDeck = () => emit({ t: 'deck', deck });
    sendDeck();
    emit({ t: 'images', images: {} });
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
    function showBanner(text, ms) { clearTimeout(bannerT); banner = text ? { text, until: ms ? Date.now() + ms : 0 } : null; if (text && ms) bannerT = setTimeout(() => { banner = null; snapshot(); }, ms); snapshot(); }
    function counterOp(id, op, n) {
      const c = counters.find(x => x.id === id); if (!c) return;
      const old = c.v; n = Math.round(Number(n) || 0);
      if (op === 'inc') c.v += n || 1; else if (op === 'dec') c.v -= n || 1; else if (op === 'reset') c.v = 0; else if (op === 'set') c.v = n;
      snapshot(); fire('counter', { id, old, v: c.v });
    }
    function fire(t, data) {
      autos.forEach(a => {
        if (!a.on || a.trig.t !== t) return;
        if (t === 'counter') { const g = a.trig; if (g.id !== data.id) return; const hit = g.repeat && g.at > 0 ? Math.floor(data.v / g.at) > Math.floor(data.old / g.at) : data.old < g.at && data.v >= g.at; if (!hit) return; }
        runSteps(a.steps, { t: 'auto', id: a.id });
      });
    }
    function step(s) {
      const flip = (v, cur) => (v === 'on' ? true : v === 'off' ? false : !cur);
      const tgts = t => (t === 'music' ? music.map(k => 'app:' + k) : [t]);
      switch (s.t) {
        case 'sound': play(s.id); break;
        case 'randomSound': { const pool = s.ids && s.ids.length ? s.ids : sounds.map(x => x.id); play(pool[Math.floor(Math.random() * pool.length)]); break; }
        case 'stopSounds': stopAll(); break;
        case 'scene': { const sc = scenes.find(x => x.id === s.id); if (sc) applyScene(sc); break; }
        case 'tts': emit({ t: 'toast', kind: 'ok', text: '🔊 « ' + s.text + ' »' }); break;
        case 'keys': emit({ t: 'toast', kind: 'ok', text: 'Touches envoyées : ' + s.combo }); break;
        case 'text': emit({ t: 'toast', kind: 'ok', text: 'Texte écrit sur le PC' }); break;
        case 'open': case 'url': emit({ t: 'toast', kind: 'ok', text: 'Ouvert sur le PC : ' + (s.path || s.url) }); break;
        case 'http': emit({ t: 'toast', kind: 'ok', text: 'Requête ' + s.method + ' envoyée' }); break;
        case 'system': emit({ t: 'toast', kind: 'ok', text: 'Windows : ' + s.a }); break;
        case 'tiktok': {
          const sc = s.a === 'scene' ? (tiktok.scenes.find(x => x.name === s.scene) || tiktok.scenes[s.i]) : null;
          if (s.a === 'start') { if (tiktok.live === 2) { emit({ t: 'toast', kind: 'ok', text: 'Le LIVE est déjà en cours' }); break; } tiktok.live = 2; snapshot(); }
          else if (s.a === 'stop') { if (!tiktok.live) { emit({ t: 'toast', kind: 'ok', text: 'Aucun LIVE en cours' }); break; } tiktok.live = 0; snapshot(); }
          else if (s.a === 'pause' && tiktok.live) { tiktok.live = tiktok.live === 2 ? 1 : 2; snapshot(); }
          else if (s.a === 'scene' && sc) { tiktok.cur = sc.name; snapshot(); }
          const combo = tiktok.direct.includes(s.a) || (s.a === 'scene' ? sc && sc.combo : tiktok.acts[s.a]);
          const label = s.a === 'scene' ? 'Scène « ' + (sc ? sc.name : '?') + ' »' : TTL[s.a];
          emit(combo ? { t: 'toast', kind: 'ok', text: 'LIVE Studio : ' + label } : { t: 'toast', kind: 'error', text: 'Donne un raccourci à « ' + label + ' » dans LIVE Studio' });
          break;
        }
        case 'mic': st.in.mute = s.v === 'off' ? true : s.v === 'on' ? false : !st.in.mute; snapshot(); break;
        case 'mute': tgts(s.target).forEach(t => { const o = find(t); if (o) o.mute = flip(s.v, o.mute); }); snapshot(); break;
        case 'vol': tgts(s.target).forEach(t => { const o = find(t); if (o) fades.push({ target: t, from: o.vol, to: s.v, t0: Date.now(), ms: s.ms || 1 }); }); break;
        case 'volStep': tgts(s.target).forEach(t => { const o = find(t); if (o) o.vol = Math.max(0, Math.min(1, o.vol + s.d)); }); snapshot(); break;
        case 'media': send({ t: 'media', a: s.a }); break;
        case 'live': if (s.a === 'start' || (s.a === 'toggle' && !live.start)) send({ t: 'live.start' }); else send({ t: 'live.stop' }); break;
        case 'panic': send({ t: 'panic', v: flip(s.v, !!panic) }); break;
        case 'duck': duck.on = flip(s.v, duck.on); snapshot(); break;
        case 'undo': undo = false; snapshot(); break;
        case 'counter': counterOp(s.id, s.op, s.n); break;
        case 'overlay': showBanner(s.text, s.ms); break;
        case 'timer': if (s.a === 'cancel') send({ t: 'timer.cancel' }); else send({ t: 'timer.start', sec: s.sec, label: s.label }); break;
        case 'macro': runMacro(s.id); break;
        case 'device': send({ t: 'default', id: s.id }); break;
        case 'obs': {
          if (s.a === 'scene') obs.scene = s.name;
          if (s.a === 'stream') obs.streaming = flip(s.v, obs.streaming);
          if (s.a === 'record') { obs.recording = flip(s.v, obs.recording); if (!obs.recording) obs.recPaused = false; }
          if (s.a === 'recPause' && obs.recording) obs.recPaused = flip(s.v, obs.recPaused);
          if (s.a === 'vcam') obs.vcam = flip(s.v, obs.vcam);
          if (s.a === 'replay') emit({ t: 'toast', kind: 'ok', text: 'Replay OBS enregistré' });
          if (s.a === 'mute') { const m = obs.muted.includes(s.name); obs.muted = m ? obs.muted.filter(x => x !== s.name) : obs.muted.concat(s.name); }
          snapshot(); break;
        }
      }
    }
    function runSteps(steps, ev) {
      if (ev) emit(Object.assign({ running: true }, ev));
      let delay = 0;
      (steps || []).forEach(s => {
        if (s.t === 'wait') { delay += s.ms; return; }
        setTimeout(() => step(s), delay);
        delay += 60;
      });
      if (ev) setTimeout(() => emit(Object.assign({ running: false }, ev)), delay + 300);
    }
    const findKey = id => { for (const p of deck.profiles) for (const g of p.pages) for (const k of g.keys) if (k.id === id) return k; return null; };
    function runMacro(id) { const mc = macros.find(x => x.id === id); if (mc) runSteps(mc.steps, { t: 'macro', id }); }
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
        case 'live.start': if (!live.start) { live.start = Date.now(); fire('liveStart'); } snapshot(); break;
        case 'live.stop': if (live.start) { live.last = Date.now() - live.start; live.start = null; } snapshot(); break;
        case 'timer.start': timer = { end: Date.now() + m.sec * 1000, total: m.sec * 1000, label: m.label || '' }; setTimeout(() => { if (timer.end && timer.end <= Date.now() + 50) { timer = { end: null }; emit({ t: 'alarm', text: 'Minuteur terminé' }); fire('timerEnd'); snapshot(); } }, m.sec * 1000); snapshot(); break;
        case 'timer.cancel': timer = { end: null, total: 0, label: '' }; snapshot(); break;
        case 'music.toggle': music = music.includes(m.key) ? music.filter(k => k !== m.key) : music.concat(m.key); snapshot(); break;
        case 'app.hide': hidden = m.hidden ? hidden.concat(m.key) : hidden.filter(k => k !== m.key); snapshot(); break;
        case 'app.order': order = m.order; snapshot(); break;
        case 'deck.set': deck = JSON.parse(JSON.stringify(m.deck)); sendDeck(); break;
        case 'deck.reset': deck = defaultDeck(); sendDeck(); break;
        case 'key.run': { const k = findKey(m.id); if (k) runSteps((m.hold ? k.hold : k.steps).filter(s => s.t !== 'page' && s.t !== 'profile'), { t: 'key', id: k.id }); break; }
        case 'steps.run': runSteps(m.steps); break;
        case 'counter.save': { const i = counters.findIndex(x => x.id === m.counter.id); if (i >= 0) counters[i] = m.counter; else counters.push(m.counter); snapshot(); break; }
        case 'counter.delete': counters = counters.filter(x => x.id !== m.id); snapshot(); break;
        case 'counter.op': counterOp(m.id, m.op, m.n); break;
        case 'auto.save': { const a = JSON.parse(JSON.stringify(m.auto)); if (!a.id) a.id = uid(); const i = autos.findIndex(x => x.id === a.id); if (i >= 0) autos[i] = a; else autos.push(a); snapshot(); break; }
        case 'auto.delete': autos = autos.filter(x => x.id !== m.id); snapshot(); break;
        case 'auto.toggle': { const a = autos.find(x => x.id === m.id); if (a) a.on = !!m.on; snapshot(); break; }
        case 'auto.run': { const a = autos.find(x => x.id === m.id); if (a) runSteps(a.steps, { t: 'auto', id: a.id }); break; }
        case 'banner.show': showBanner(m.text, m.ms); break;
        case 'banner.hide': showBanner('', 0); break;
        case 'obs.set': ['on', 'host', 'port'].forEach(k => { if (m[k] != null) obs[k] = m[k]; }); if (m.pass) obs.hasPass = true; obs.status = obs.on ? 'ok' : 'off'; snapshot(); break;
        case 'tiktok.refresh': snapshot(); break;
        case 'tiktok.key': {
          tiktok.own = tiktok.own || {}; tiktok.ls = tiktok.ls || {};
          if (String(m.id).startsWith('scene:')) {
            const sc = tiktok.scenes.find(x => 'scene:' + x.name === m.id);
            if (sc) { if (sc.ls === undefined) sc.ls = sc.combo; sc.combo = m.combo || sc.ls; sc.own = !!m.combo; }
          } else {
            if (!(m.id in tiktok.ls)) tiktok.ls[m.id] = tiktok.acts[m.id] || null;
            tiktok.acts[m.id] = m.combo || tiktok.ls[m.id]; if (m.combo) tiktok.own[m.id] = true; else delete tiktok.own[m.id];
          }
          snapshot(); break;
        }
        case 'obs.action': step(Object.assign({ t: 'obs' }, m.step)); break;
        case 'config.export': emit({ t: 'export', data: { app: 'onda', format: 1, version: window.ONDA_VERSION, exported: new Date().toISOString(), cfg: { deck, counters, autos, scenes, macros } } }); break;
        case 'config.import': { const c = m.data && m.data.cfg; if (c && c.deck) { deck = c.deck; sendDeck(); } if (c && c.counters) counters = c.counters; if (c && c.autos) autos = c.autos; snapshot(); emit({ t: 'toast', kind: 'ok', text: 'Configuration importée' }); break; }
      }
      return true;
    }
    return { send, stop() { clearInterval(lvTimer); clearInterval(mediaTimer); } };
  }
  window.Demo = { start };
})();
