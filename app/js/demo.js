/* Onda — mode démo : un PC simulé qui répond comme l'agent, pour essayer l'interface sans PC. */
(function () {
  'use strict';
  function svgIcon(bg, fg, letter) {
    const s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="${bg}"/><text x="32" y="42" font-family="Arial" font-weight="700" font-size="30" text-anchor="middle" fill="${fg}">${letter}</text></svg>`;
    return 'data:image/svg+xml,' + encodeURIComponent(s);
  }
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
    const media = { current: 'Spotify.exe', sessions: [{ app: 'Spotify.exe', name: 'Spotify', title: 'Nuit d’été', artist: 'Lofi Café', status: 'playing', cover: null, prev: true, next: true }] };
    const tracks = [['Nuit d’été', 'Lofi Café'], ['Ondes douces', 'Chill Room'], ['Retour au calme', 'Studio 7']];
    let ti = 0;
    let scenes = [
      { id: 'start', name: 'Début de live', icon: 'live', fade: 800, items: { in: { mute: false }, music: { v: 0.3 } } },
      { id: 'talk', name: 'Discussion', icon: 'talk', fade: 800, items: { in: { mute: false }, music: { v: 0.12 } } },
      { id: 'pause', name: 'Pause', icon: 'coffee', fade: 1200, items: { in: { mute: true }, music: { v: 0.7 } } },
      { id: 'end', name: 'Fin du live', icon: 'flag', fade: 1500, items: { in: { mute: true }, music: { v: 0.5 } } },
    ];
    let shortcuts = [{ id: 'k1', name: 'Scène suivante', combo: 'ctrl+alt+right' }, { id: 'k2', name: 'Effet sonore', combo: 'ctrl+alt+1' }];
    let music = ['spotify.exe'], hidden = [], order = [];
    const fades = [];
    const emit = m => setTimeout(() => onMessage(JSON.parse(JSON.stringify(m))), 0);
    const snapshot = () => emit({ t: 'state', name: 'PC de démo', version: window.ONDA_VERSION, engine: 'ok', audio: st, media, scenes, shortcuts, music, hidden, order });
    const find = t => t === 'out' ? st.out : t === 'in' ? st.in : st.apps.find(a => 'app:' + a.key === t);
    emit({ t: 'auth', ok: true, local: false });
    snapshot();
    emit({ t: 'icons', icons: { 'tiktok live studio.exe': svgIcon('#111', '#ff3b5c', 'T'), 'spotify.exe': svgIcon('#1db954', '#071', '♫'), 'discord.exe': svgIcon('#5865f2', '#fff', 'D'), 'chrome.exe': svgIcon('#fff', '#4285f4', 'C') } });
    const lvTimer = setInterval(() => {
      const t = Date.now() / 1000;
      const a = {};
      st.apps.forEach((app, i) => { a[app.key] = app.active && !app.mute ? Math.max(0, (Math.sin(t * (2 + i) + i) * .5 + .5) * app.vol * (media.sessions[0].status === 'playing' || i !== 1 ? .8 : 0)) : 0; });
      const voice = st.in.mute ? 0 : Math.max(0, Math.sin(t * 7) * Math.sin(t * 1.3)) * st.in.vol;
      onMessage({ t: 'lv', o: st.out.mute ? 0 : Math.max(...Object.values(a)) * st.out.vol, i: voice, a });
      const now = Date.now();
      let changed = false;
      for (let i = fades.length - 1; i >= 0; i--) {
        const f = fades[i], k = Math.min(1, (now - f.t0) / f.ms), o = find(f.target);
        if (o) { o.vol = f.from + (f.to - f.from) * k; changed = true; }
        if (k >= 1) fades.splice(i, 1);
      }
      if (changed) snapshot();
    }, 50);
    function send(m) {
      const o = find(m.target);
      switch (m.t) {
        case 'vol': if (o) { o.vol = Math.max(0, Math.min(1, m.v)); snapshot(); } break;
        case 'mute': if (o) { o.mute = typeof m.v === 'boolean' ? m.v : !o.mute; snapshot(); } break;
        case 'default': { const d = st.outs.find(x => x.id === m.id) || st.ins.find(x => x.id === m.id); if (d) { if (st.outs.includes(d)) st.out = Object.assign({}, st.out, d); else st.in = Object.assign({}, st.in, d); snapshot(); } break; }
        case 'media': {
          const s = media.sessions[0];
          if (m.a === 'next' || m.a === 'prev') { ti = (ti + (m.a === 'next' ? 1 : tracks.length - 1)) % tracks.length; s.title = tracks[ti][0]; s.artist = tracks[ti][1]; s.status = 'playing'; }
          else s.status = s.status === 'playing' ? 'paused' : 'playing';
          snapshot(); break;
        }
        case 'scene.apply': {
          const sc = scenes.find(x => x.id === m.id); if (!sc) break;
          const it = sc.items || {};
          const apply = (target, v) => { const x = find(target); if (!x || !v) return; if (typeof v.mute === 'boolean') x.mute = v.mute; if (v.v != null) fades.push({ target, from: x.vol, to: v.v, t0: Date.now(), ms: sc.fade || 1 }); };
          apply('out', it.out); apply('in', it.in);
          if (it.music) music.forEach(k => apply('app:' + k, it.music));
          if (it.apps) Object.entries(it.apps).forEach(([k, v]) => apply('app:' + k, v));
          emit({ t: 'scene', id: sc.id }); snapshot(); break;
        }
        case 'scene.save': {
          const s = m.scene || {};
          let sc = scenes.find(x => x.id === s.id);
          if (!sc) { sc = { id: 's' + Date.now(), icon: 'star', fade: 800, items: {} }; scenes.push(sc); }
          ['name', 'icon', 'fade'].forEach(k => { if (s[k] != null) sc[k] = s[k]; });
          if (s.capture) { sc.items = {}; if (s.capture.in) sc.items.in = { v: st.in.vol, mute: st.in.mute }; if (s.capture.out) sc.items.out = { v: st.out.vol, mute: st.out.mute }; if (s.capture.apps) { sc.items.apps = {}; st.apps.filter(a => !a.sys).forEach(a => { sc.items.apps[a.key] = { v: a.vol, mute: a.mute }; }); } }
          else if (s.items) sc.items = s.items;
          snapshot(); break;
        }
        case 'scene.delete': scenes = scenes.filter(x => x.id !== m.id); snapshot(); break;
        case 'shortcut.save': { let s = shortcuts.find(x => x.id === m.id); if (!s) { s = { id: 'k' + Date.now() }; shortcuts.push(s); } s.name = m.name; s.combo = m.combo; snapshot(); break; }
        case 'shortcut.delete': shortcuts = shortcuts.filter(x => x.id !== m.id); snapshot(); break;
        case 'shortcut.run': emit({ t: 'toast', kind: 'ok', text: 'Raccourci envoyé' }); break;
        case 'music.toggle': music = music.includes(m.key) ? music.filter(k => k !== m.key) : music.concat(m.key); snapshot(); break;
        case 'app.hide': hidden = m.hidden ? hidden.concat(m.key) : hidden.filter(k => k !== m.key); snapshot(); break;
        case 'app.order': order = m.order; snapshot(); break;
      }
      return true;
    }
    return { send, stop() { clearInterval(lvTimer); } };
  }
  window.Demo = { start };
})();
