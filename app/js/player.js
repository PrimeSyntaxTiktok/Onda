/* Onda — lecteur de sons du PC (fenêtre invisible d'Electron) : sons intégrés synthétisés, fichiers et voix. */
(function () {
  'use strict';
  const bridge = window.ondaPlayer;
  if (!bridge) return;
  const ctx = new AudioContext({ latencyHint: 'interactive' });
  const master = ctx.createGain();
  master.gain.value = 0.8;
  master.connect(ctx.destination);
  const live = new Map(); // id -> { stop() }
  let noise = null;

  function emitPlaying() { bridge.emit({ t: 'playing', ids: [...live.keys()] }); }
  function noiseBuf() {
    if (noise) return noise;
    noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return noise;
  }

  /* ───────── Briques de synthèse ───────── */
  function env(param, t, a, hold, rel, peak) {
    param.setValueAtTime(0.0001, t);
    param.exponentialRampToValueAtTime(peak, t + a);
    param.setValueAtTime(peak, t + a + hold);
    param.exponentialRampToValueAtTime(0.0001, t + a + hold + rel);
  }
  function tone(out, o) {
    const osc = ctx.createOscillator(), g = ctx.createGain();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(o.f, o.t);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, o.t + (o.glide || o.dur));
    if (o.detune) osc.detune.value = o.detune;
    env(g.gain, o.t, o.a || 0.005, o.hold || 0, o.dur, o.vol || 0.3);
    osc.connect(g);
    let last = g;
    if (o.lp) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = o.lp; g.connect(f); last = f; }
    last.connect(out);
    if (o.vib) { const l = ctx.createOscillator(), lg = ctx.createGain(); l.frequency.value = o.vib[0]; lg.gain.value = o.vib[1]; l.connect(lg); lg.connect(osc.frequency); l.start(o.t); l.stop(o.t + (o.a || 0.005) + (o.hold || 0) + o.dur + 0.05); }
    osc.start(o.t);
    osc.stop(o.t + (o.a || 0.005) + (o.hold || 0) + o.dur + 0.05);
    return osc;
  }
  function burst(out, o) {
    const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = noiseBuf();
    f.type = o.ft || 'bandpass'; f.frequency.setValueAtTime(o.f || 1500, o.t); f.Q.value = o.q || 1;
    if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, o.t + (o.glide || o.dur));
    env(g.gain, o.t, o.a || 0.002, o.hold || 0, o.dur, o.vol || 0.4);
    src.connect(f); f.connect(g); g.connect(out);
    src.start(o.t, Math.random() * 1.5);
    src.stop(o.t + (o.a || 0.002) + (o.hold || 0) + o.dur + 0.05);
  }
  const kick = (out, t, v) => tone(out, { f: 150, to: 45, glide: 0.12, dur: 0.25, t, vol: v || 0.9 });
  const snare = (out, t, v) => { burst(out, { t, f: 2200, q: 0.7, dur: 0.11, vol: v || 0.5 }); tone(out, { f: 190, to: 140, dur: 0.07, t, vol: (v || 0.5) * 0.5, type: 'triangle' }); };
  const crash = (out, t, v, d) => burst(out, { t, ft: 'highpass', f: 5200, q: 0.4, dur: d || 1.6, vol: v || 0.35 });

  // Chaque son renvoie sa durée en secondes.
  const SYNTH = {
    applause(out, t) {
      burst(out, { t, f: 1800, q: 0.5, a: 0.4, hold: 1.8, dur: 1.2, vol: 0.12 });
      for (let i = 0; i < 90; i++) {
        const x = Math.random(), at = t + 0.05 + 3 * (x < 0.5 ? Math.sqrt(x / 2) : 1 - Math.sqrt((1 - x) / 2));
        burst(out, { t: at, f: 900 + Math.random() * 1800, q: 1.1, dur: 0.05 + Math.random() * 0.07, vol: 0.15 + Math.random() * 0.35 });
      }
      return 3.6;
    },
    airhorn(out, t) {
      [[0, 0.2], [0.3, 0.2], [0.6, 0.95]].forEach(([d, len]) => {
        [452, 456, 904].forEach((f, i) => tone(out, { type: 'sawtooth', f, t: t + d, a: 0.02, hold: len, dur: 0.12, vol: i === 2 ? 0.06 : 0.14, lp: 2800 }));
      });
      return 1.8;
    },
    drumroll(out, t) {
      let at = t, n = 0;
      while (at < t + 2.3) { const k = (at - t) / 2.3; snare(out, at, 0.12 + k * 0.4); at += 0.075 - k * 0.04; n++; }
      kick(out, at + 0.02, 1); crash(out, at + 0.02, 0.45, 2);
      return at - t + 2.2;
    },
    rimshot(out, t) {
      tone(out, { f: 210, to: 130, dur: 0.16, t, vol: 0.6 });
      tone(out, { f: 150, to: 90, dur: 0.2, t: t + 0.2, vol: 0.6 });
      kick(out, t + 0.46, 0.9); snare(out, t + 0.46, 0.35); crash(out, t + 0.46, 0.35, 1.1);
      return 1.8;
    },
    ding(out, t) {
      [[1, 0.35, 2.2], [2.76, 0.12, 1.4], [5.4, 0.06, 0.9], [8.93, 0.03, 0.5]].forEach(([k, v, d]) => tone(out, { f: 988 * k, t, dur: d, vol: v }));
      return 2.4;
    },
    win(out, t) {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(out, { type: 'square', f, t: t + i * 0.11, dur: 0.12, vol: 0.09, lp: 3500 }));
      [523.25, 659.25, 783.99, 1046.5].forEach(f => tone(out, { type: 'triangle', f, t: t + 0.46, a: 0.02, hold: 0.45, dur: 0.5, vol: 0.12, vib: [6, 6] }));
      return 1.6;
    },
    fail(out, t) {
      [[392, 0.38], [370, 0.38], [349.2, 0.38], [329.6, 1.1]].forEach(([f, d], i) => {
        tone(out, { type: 'sawtooth', f, t: t + i * 0.45, a: 0.03, hold: d * 0.6, dur: d * 0.4, vol: 0.13, lp: 1100, vib: i === 3 ? [5.5, 9] : null });
      });
      return 2.6;
    },
    whoosh(out, t) {
      burst(out, { t, f: 300, to: 3200, glide: 0.45, q: 2.5, a: 0.35, hold: 0.05, dur: 0.45, vol: 0.6 });
      return 1;
    },
    countdown(out, t) {
      for (let i = 0; i < 3; i++) tone(out, { f: 880, t: t + i, dur: 0.16, hold: 0.06, vol: 0.28 });
      tone(out, { f: 1760, t: t + 3, hold: 0.45, dur: 0.25, vol: 0.3 });
      return 3.8;
    },
    buzzer(out, t) {
      [110, 113.5, 220].forEach(f => tone(out, { type: 'square', f, t, a: 0.01, hold: 0.7, dur: 0.1, vol: 0.1, lp: 1400 }));
      return 0.95;
    },
    pop(out, t) {
      tone(out, { f: 750, to: 160, glide: 0.07, dur: 0.09, t, vol: 0.6 });
      burst(out, { t, f: 3000, dur: 0.02, vol: 0.2 });
      return 0.3;
    },
    suspense(out, t) {
      [55, 55.6, 82.4].forEach(f => tone(out, { type: 'sawtooth', f, t, a: 1.2, hold: 2.2, dur: 1, vol: 0.12, lp: 420, vib: [0.3, 1.5] }));
      [880, 932.3].forEach(f => tone(out, { f, t: t + 0.8, a: 1, hold: 1.6, dur: 0.9, vol: 0.025, vib: [5, 4] }));
      return 4.6;
    },
    cash(out, t) {
      for (let i = 0; i < 6; i++) burst(out, { t: t + i * 0.035, f: 6000, q: 3, dur: 0.04, vol: 0.18 });
      tone(out, { f: 2093, t: t + 0.2, dur: 0.8, vol: 0.2 });
      tone(out, { f: 2637, t: t + 0.32, dur: 0.9, vol: 0.18 });
      return 1.4;
    },
    heartbeat(out, t) {
      for (let i = 0; i < 4; i++) { const b = t + i * 0.85; tone(out, { f: 70, to: 40, dur: 0.14, t: b, vol: 0.95 }); tone(out, { f: 62, to: 38, dur: 0.16, t: b + 0.22, vol: 0.7 }); }
      return 3.6;
    },
    sparkle(out, t) {
      for (let i = 0; i < 22; i++) tone(out, { f: 1800 + Math.random() * 4200, t: t + Math.random() * 1.1, dur: 0.25 + Math.random() * 0.3, vol: 0.05 + Math.random() * 0.06 });
      return 1.7;
    },
  };

  /* ───────── Lecture ───────── */
  function stop(id) {
    if (id) { const v = live.get(id); if (v) { live.delete(id); v.stop(); } }
    else { [...live.values()].forEach(v => v.stop()); live.clear(); }
    emitPlaying();
  }
  async function play(m) {
    if (ctx.state === 'suspended') await ctx.resume().catch(() => {});
    if (live.has(m.id)) { const v = live.get(m.id); live.delete(m.id); v.stop(); }
    const g = ctx.createGain();
    g.gain.value = Math.max(0, Math.min(1, m.vol == null ? 1 : m.vol));
    g.connect(master);
    const entry = { stop: () => { try { g.gain.setTargetAtTime(0, ctx.currentTime, 0.03); setTimeout(() => g.disconnect(), 200); } catch (e) { /* */ } } };
    if (m.builtin && SYNTH[m.builtin]) {
      let timer = null;
      const once = () => {
        const d = SYNTH[m.builtin](g, ctx.currentTime + 0.02);
        timer = setTimeout(() => { if (live.get(m.id) !== entry) return; if (m.loop) once(); else { live.delete(m.id); g.disconnect(); emitPlaying(); } }, d * 1000 + 60);
      };
      const base = entry.stop;
      entry.stop = () => { clearTimeout(timer); base(); };
      live.set(m.id, entry);
      once();
    } else if (m.file) {
      const el = new Audio('app://onda/__sounds/' + encodeURIComponent(m.file));
      el.loop = !!m.loop;
      const src = ctx.createMediaElementSource(el);
      src.connect(g);
      const base = entry.stop;
      entry.stop = () => { base(); setTimeout(() => { el.pause(); el.removeAttribute('src'); el.load(); }, 150); };
      el.onended = () => { if (live.get(m.id) === entry) { live.delete(m.id); g.disconnect(); emitPlaying(); } };
      el.onerror = () => { if (live.get(m.id) === entry) { live.delete(m.id); emitPlaying(); } bridge.emit({ t: 'error', text: 'Lecture du son impossible' }); };
      live.set(m.id, entry);
      el.play().catch(() => {});
    } else return;
    emitPlaying();
  }

  /* ───────── Voix ───────── */
  function voices() {
    const list = speechSynthesis.getVoices().map(v => ({ name: v.name, lang: v.lang }));
    list.sort((a, b) => (b.lang.startsWith('fr') - a.lang.startsWith('fr')) || a.name.localeCompare(b.name));
    bridge.emit({ t: 'voices', list });
  }
  speechSynthesis.onvoiceschanged = voices;
  setTimeout(voices, 500);
  function say(m) {
    const u = new SpeechSynthesisUtterance(m.text);
    const all = speechSynthesis.getVoices();
    const v = all.find(x => x.name === m.voice) || all.find(x => /^fr/i.test(x.lang));
    if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'fr-FR';
    u.rate = m.rate || 1;
    u.volume = Math.max(0, Math.min(1, m.vol == null ? 1 : m.vol));
    speechSynthesis.speak(u);
  }

  window.__sinks = async () => {
    try { return (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audiooutput' && d.deviceId !== 'default' && d.deviceId !== 'communications').map(d => ({ id: d.deviceId, label: d.label })); }
    catch (e) { return []; }
  };

  bridge.on(m => {
    switch (m.t) {
      case 'play': play(m); break;
      case 'stop': stop(m.id); if (!m.id) speechSynthesis.cancel(); break;
      case 'master': master.gain.setTargetAtTime(Math.max(0, Math.min(1, m.vol)), ctx.currentTime, 0.05); break;
      case 'say': say(m); break;
      case 'hush': speechSynthesis.cancel(); break;
      case 'sink': if (ctx.setSinkId) ctx.setSinkId(m.id || '').catch(() => ctx.setSinkId('').catch(() => {})); break;
    }
  });
})();
