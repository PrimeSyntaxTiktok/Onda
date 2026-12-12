// Onda — agent local : pilote le moteur audio Windows et sert la télécommande (HTTP + WebSocket) sur le réseau local.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const readline = require('readline');
const { spawn } = require('child_process');
const { EventEmitter } = require('events');
const { WebSocketServer } = require('ws');
const QRCode = require('qrcode');
const { Obs, OBS_ACTS } = require('./obs');
const { TikTok, TIKTOK_ACTS } = require('./tiktok');
const { LiveStudioLink, DIRECT, DIRECT_ONLY } = require('./ttls');

const DEFAULT_PORT = 47800;
const MUSIC_APPS = ['spotify.exe', 'deezer.exe', 'applemusic.exe', 'tidal.exe', 'itunes.exe', 'amazon music.exe', 'vlc.exe', 'foobar2000.exe', 'musicbee.exe', 'aimp.exe', 'youtube music.exe', 'youtube music desktop app.exe', 'qobuz.exe', 'winamp.exe'];
const DEFAULT_SCENES = [
  { id: 'start', name: 'Début de live', icon: 'live', color: 'red', fade: 800, items: { in: { mute: false }, music: { v: 0.3 } }, extra: { live: 'start' } },
  { id: 'talk', name: 'Discussion', icon: 'talk', color: 'aqua', fade: 800, items: { in: { mute: false }, music: { v: 0.12 } } },
  { id: 'pause', name: 'Pause', icon: 'coffee', color: 'amber', fade: 1200, items: { in: { mute: true }, music: { v: 0.7 } } },
  { id: 'end', name: 'Fin du live', icon: 'flag', color: 'violet', fade: 1500, items: { in: { mute: true }, music: { v: 0.5 } }, extra: { live: 'stop' } },
];
// Sons intégrés : synthétisés par le lecteur du PC, aucun fichier à fournir.
const BUILTINS = {
  applause: ['Applaudissements', 'clap', 'amber'],
  airhorn: ['Klaxon', 'horn', 'red'],
  drumroll: ['Roulement', 'drum', 'violet'],
  rimshot: ['Ba-dum-tss', 'drum', 'pink'],
  ding: ['Ding', 'bell', 'aqua'],
  win: ['Victoire', 'trophy', 'lime'],
  fail: ['Raté', 'down', 'slate'],
  whoosh: ['Whoosh', 'wind', 'blue'],
  countdown: ['Décompte', 'timer', 'aqua'],
  buzzer: ['Buzzer', 'x', 'red'],
  pop: ['Pop', 'bubble', 'pink'],
  suspense: ['Suspense', 'moon', 'violet'],
  cash: ['Caisse', 'coin', 'lime'],
  heartbeat: ['Battements', 'heart', 'red'],
  sparkle: ['Magie', 'sparkle', 'blue'],
};
const DEFAULT_SOUNDS = ['applause', 'airhorn', 'drumroll', 'rimshot', 'ding', 'win', 'fail', 'whoosh', 'countdown'];
const COLORS = ['aqua', 'blue', 'violet', 'pink', 'red', 'amber', 'lime', 'slate'];
const STEP_TYPES = ['keys', 'wait', 'scene', 'sound', 'stopSounds', 'mic', 'media', 'tts', 'live', 'vol', 'panic', 'duck',
  'macro', 'mute', 'volStep', 'device', 'open', 'url', 'text', 'http', 'counter', 'overlay', 'timer', 'obs', 'system', 'randomSound', 'undo', 'page', 'profile', 'tiktok'];
const TRIGGERS = ['liveStart', 'liveStop', 'timerEnd', 'every', 'clock', 'counter', 'scene', 'panic', 'micMute', 'micOpen', 'obsScene', 'obsStream', 'obsStreamStop'];
const KEY_SIZES = ['1', 'w', 't', 'b'];
const onoff = v => (['on', 'off', 'toggle'].includes(v) ? v : 'toggle');
const idOf = v => (/^[A-Za-z0-9_-]{1,16}$/.test(String(v || '')) ? String(v) : null);

// Page « TikTok » : fonctions de LIVE Studio déclenchées par ses raccourcis
function tiktokPage(k) {
  return { id: 'tiktok', name: 'TikTok', keys: [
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
  ] };
}

// Deck par défaut : un profil « Live » avec trois pages prêtes à l'emploi
function defaultDeck() {
  const k = (label, icon, color, steps, extra) => Object.assign({ id: uid(5), label, icon, color, size: '1', steps, hold: [] }, extra || {});
  const sounds = DEFAULT_SOUNDS.map(kd => k(BUILTINS[kd][0], BUILTINS[kd][1], BUILTINS[kd][2], [{ t: 'sound', id: 'b-' + kd }]));
  return {
    cols: 0,
    profiles: [{
      id: 'live', name: 'Live', icon: 'live',
      pages: [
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
        { id: 'sounds', name: 'Sons', keys: [k('Retour', 'back', 'slate', [{ t: 'page', id: 'back' }])].concat(sounds, [k('Stop', 'stop', 'red', [{ t: 'stopSounds' }])]) },
        tiktokPage(k),
      ],
    }],
  };
}
const SOUND_TYPES = { 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/wave': 'wav', 'audio/vnd.wave': 'wav', 'audio/ogg': 'ogg', 'audio/webm': 'webm', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/m4a': 'm4a', 'audio/aac': 'aac', 'audio/flac': 'flac', 'audio/x-flac': 'flac', 'audio/opus': 'opus' };
const SOUND_EXT = ['mp3', 'wav', 'ogg', 'webm', 'm4a', 'aac', 'flac', 'opus'];
const MAX_SOUND = 15 * 1024 * 1024;
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};

const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');
const uid = (n = 9) => crypto.randomBytes(n).toString('base64url');
const isLoopback = a => /^(::1|127\.|::ffff:127\.)/.test(a || '');
const clamp01 = v => Math.max(0, Math.min(1, Number(v) || 0));
const clamp = (v, a, b, d) => { const n = Number(v); return Number.isFinite(n) ? Math.max(a, Math.min(b, n)) : d; };
const str = (v, max = 60) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, '').trim().slice(0, max);
const color = c => COLORS.includes(c) ? c : 'aqua';
const icon = i => /^[a-zA-Z]{1,16}$/.test(String(i || '')) ? String(i) : 'star';
const accel = a => /^[A-Za-z0-9+]{1,60}$/.test(String(a || '')) ? String(a) : '';

class Agent extends EventEmitter {
  constructor(opts) {
    super();
    this.appDir = opts.appDir;
    this.dataDir = opts.dataDir;
    this.soundDir = path.join(this.dataDir, 'sounds');
    this.enginePath = opts.enginePath;
    this.version = opts.version || '0.0.0';
    this.name = opts.name || os.hostname();
    this.file = path.join(this.dataDir, 'onda.json');
    this.localToken = uid(24);
    this.audio = null;
    this.media = null;
    this.icons = {};
    this.covers = new Map();
    this.clients = new Set();
    this.fails = new Map();
    this.failTotal = 0;
    this.engine = null;
    this.engineReady = false;
    this.stopping = false;
    this.pushTimer = null;
    // État du direct (non enregistré)
    this.duck = { active: false, base: {}, above: 0, voice: 0 };
    this.panic = null;      // { in, apps } : états de coupure à restaurer
    this.solo = null;       // { key, apps }
    this.undo = null;       // instantané avant la dernière scène
    this.playing = new Set();
    this.player = null;     // fonction d'envoi vers le lecteur de sons (Electron)
    this.voices = [];
    this.macroRuns = new Map();
    this.hotkeyErrors = [];
    this.timerT = null;
    this.banner = null;
    this.bannerT = null;
    this.deckRev = 1;
    this.firing = 0;
    this.autoLast = new Map();
    this.lastMic = null;
    this.host = opts.host || {};
    this.started = Date.now();
    this.tiktok = new TikTok();
    this.ttls = new LiveStudioLink(opts.ttls);
    this.ttls.on('change', () => { clearTimeout(this.ttlsPush); this.ttlsPush = setTimeout(() => this.push(), 250); });
    this.obs = new Obs();
    this.obs.on('change', () => this.push());
    this.obs.on('scene', name => this.fire('obsScene', { name }));
    this.obs.on('stream', on => this.fire(on ? 'obsStream' : 'obsStreamStop'));
    this.load();
    this.port = Number(opts.port) || this.cfg.port || DEFAULT_PORT;
  }

  /* ───────── Configuration ───────── */

  load() {
    let c = {};
    try { c = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch (e) { /* première ouverture */ }
    const obj = (v, d) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.assign({}, d, v) : Object.assign({}, d));
    let macros = Array.isArray(c.macros) ? c.macros : null;
    if (!macros) {
      macros = (Array.isArray(c.shortcuts) ? c.shortcuts : []).map(s => ({ id: s.id, name: s.name, icon: 'keyboard', color: 'blue', steps: [{ t: 'keys', combo: s.combo }] }));
    }
    this.cfg = {
      id: c.id || uid(8),
      port: c.port || DEFAULT_PORT,
      devices: Array.isArray(c.devices) ? c.devices : [],
      scenes: Array.isArray(c.scenes) ? c.scenes : JSON.parse(JSON.stringify(DEFAULT_SCENES)),
      macros,
      sounds: Array.isArray(c.sounds) ? c.sounds : DEFAULT_SOUNDS.map(k => this.builtinSound(k)),
      music: Array.isArray(c.music) ? c.music : MUSIC_APPS.slice(),
      hidden: Array.isArray(c.hidden) ? c.hidden : [],
      order: Array.isArray(c.order) ? c.order : [],
      pins: Array.isArray(c.pins) ? c.pins : ['sound:b-applause', 'sound:b-airhorn', 'sound:b-drumroll', 'sound:b-win'],
      duck: obj(c.duck, { on: false, amount: 0.25, threshold: -36, release: 900 }),
      limit: obj(c.limit, { out: 1 }),
      live: obj(c.live, { start: null, last: 0 }),
      timer: obj(c.timer, { end: null, total: 0, label: '' }),
      soundVol: clamp(c.soundVol, 0, 1, 0.8),
      tts: obj(c.tts, { voice: '', rate: 1, vol: 1 }),
      hotkeys: obj(c.hotkeys, { mic: '', panic: '', duck: '', live: '', stop: '' }),
      images: obj(c.images, {}),
      counters: Array.isArray(c.counters) ? c.counters : [{ id: 'gifts', name: 'Cadeaux', v: 0, goal: 50, icon: 'gift', color: 'pink', show: true }],
      autos: Array.isArray(c.autos) ? c.autos : [
        { id: 'a1', name: 'Rappel abonnement', on: false, trig: { t: 'every', min: 15, liveOnly: true }, steps: [{ t: 'tts', text: 'Pense à t’abonner si le live te plaît !' }, { t: 'overlay', text: 'Abonne-toi si le live te plaît ❤', ms: 8000 }] },
        { id: 'a2', name: 'Fin du minuteur', on: true, trig: { t: 'timerEnd' }, steps: [{ t: 'sound', id: 'b-ding' }] },
      ],
      obs: obj(c.obs, { on: false, host: '127.0.0.1', port: 4455, pass: '' }),
      tiktok: obj(c.tiktok, { keys: {} }),
    };
    if (!this.cfg.tiktok.keys || typeof this.cfg.tiktok.keys !== 'object' || Array.isArray(this.cfg.tiktok.keys)) this.cfg.tiktok.keys = {};
    this.cfg.deck = c.deck ? this.cleanDeck(c.deck) : defaultDeck();
    if (c.deck && !(c.deckV >= 2) && !this.cfg.obs.on) this.migrateDeck(this.cfg.deck);
    this.cfg.deckV = 2;
    this.cfg.counters = this.cfg.counters.slice(0, 24).map(x => this.cleanCounter(x));
    this.cfg.autos = this.cfg.autos.slice(0, 40).map(x => this.cleanAuto(x));
    this.gcImages();
    this.code = this.newCode();
    this.save();
    this.armTimer();
  }

  builtinSound(kind) {
    const b = BUILTINS[kind];
    return { id: 'b-' + kind, name: b[0], icon: b[1], color: b[2], builtin: kind, vol: 1, loop: false };
  }

  save() {
    try {
      fs.mkdirSync(this.dataDir, { recursive: true });
      const tmp = this.file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(this.cfg, null, 2));
      fs.renameSync(tmp, this.file);
    } catch (e) { this.emit('log', 'sauvegarde impossible : ' + e.message); }
  }

  // 1.2.1 : la page OBS du deck par défaut devient la page TikTok LIVE Studio
  migrateDeck(deck) {
    const p = deck.profiles.find(x => x.id === 'live');
    if (!p) return;
    const i = p.pages.findIndex(g => g.id === 'obs');
    if (i < 0 || p.pages.some(g => g.id === 'tiktok')) return;
    const onlyObs = p.pages[i].keys.every(k => (k.steps || []).every(s => ['obs', 'system', 'page'].includes(s.t)));
    if (!onlyObs) return;
    const mk = (label, icon, color, steps, extra) => Object.assign({ id: uid(5), label, icon, color, size: '1', steps, hold: [] }, extra || {});
    const ids = new Set();
    deck.profiles.forEach(x => x.pages.forEach(g => g.keys.forEach(k => ids.add(k.id))));
    const page = tiktokPage(mk);
    page.keys.forEach(k => { while (ids.has(k.id)) k.id = uid(5); ids.add(k.id); });
    p.pages[i] = page;
    p.pages.forEach(g => g.keys.forEach(k => {
      if ((k.steps || []).length === 1 && k.steps[0].t === 'page' && k.steps[0].id === 'obs') { k.steps[0].id = 'tiktok'; k.label = 'TikTok'; k.icon = 'live'; k.color = 'pink'; }
    }));
  }

  newCode() { return String(crypto.randomInt(0, 1000000)).padStart(6, '0'); }

  /* ───────── TikTok LIVE Studio ───────── */

  // TikTok LIVE Studio : liaison directe d'abord (marche même quand LIVE Studio est au premier plan), clavier en secours
  tiktokStep(s) {
    if (this.ttls.ready && DIRECT.has(s.a)) {
      const sc = s.a === 'scene' ? this.tiktok.findScene(s) : null;
      const arg = sc ? Object.assign({}, s, { scene: sc.key }) : s;
      this.ttls.run(s.a, arg).then(r => {
        if (!r.done) { this.tiktokKeys(s); return; }
        if (r.text) this.broadcast({ t: 'toast', kind: r.kind === 'error' ? 'error' : 'ok', text: r.text });
      }).catch(() => this.tiktokKeys(s));
      return;
    }
    if (DIRECT_ONLY.has(s.a)) {
      this.broadcast({ t: 'toast', kind: 'error', text: 'Ouvre TikTok LIVE Studio : « ' + this.tiktok.label(s) + ' » passe par sa liaison directe' });
      return;
    }
    this.tiktokKeys(s);
  }

  tiktokKeys(s) {
    if (this.tiktok.refresh(true)) this.push();
    const combo = this.tiktok.comboFor(s, this.cfg.tiktok.keys);
    if (!combo) {
      const v = this.tiktok.view(this.cfg.tiktok.keys);
      const sug = s.a === 'scene' ? ((v.scenes.find(x => x.name === (this.tiktok.findScene(s) || {}).key) || {}).suggest) : v.suggest[s.a];
      const text = !this.tiktok.data.found ? 'TikTok LIVE Studio introuvable sur ce PC'
        : s.a === 'scene' && !this.tiktok.findScene(s) ? 'Scène LIVE Studio introuvable'
        : 'Donne un raccourci à « ' + this.tiktok.label(s) + ' » dans LIVE Studio' + (sug ? ' (ex. ' + sug.split('+').map(k => k.length === 1 ? k.toUpperCase() : k.charAt(0).toUpperCase() + k.slice(1)).join(' + ') + ')' : '');
      this.broadcast({ t: 'toast', kind: 'error', text });
      return;
    }
    this.send({ c: 'keys', combo });
  }

  /* ───────── Démarrage ───────── */

  start() {
    this.obs.configure(this.cfg.obs);
    clearInterval(this.autoTick);
    this.autoTick = setInterval(() => this.tickAutos(), 10000);
    this.tiktok.refresh(true);
    this.ttls.start();
    clearInterval(this.ttTick);
    this.ttTick = setInterval(() => { if (this.tiktok.refresh()) this.push(); }, 5000);
    if (!this.engineLaunched) { this.engineLaunched = true; this.startEngine(); this.emitHotkeys(); }
    this.server = http.createServer((req, res) => this.http(req, res));
    this.wss = new WebSocketServer({ noServer: true, maxPayload: 512 * 1024 });
    this.server.on('upgrade', (req, sock, head) => {
      if (new URL(req.url, 'http://x').pathname !== '/ws') { sock.destroy(); return; }
      this.wss.handleUpgrade(req, sock, head, ws => this.connect(ws, req));
    });
    return new Promise((resolve, reject) => {
      const onErr = e => { this.server.off('listening', onOk); reject(e); };
      const onOk = () => { this.server.off('error', onErr); this.server.on('error', e => this.emit('log', 'serveur : ' + e.message)); resolve(this.port); };
      this.server.once('error', onErr);
      this.server.once('listening', onOk);
      this.server.listen(this.port, '0.0.0.0');
    });
  }

  stop() {
    this.obs.stop();
    clearInterval(this.autoTick);
    this.ttls.stop();
    clearInterval(this.ttTick);
    this.stopping = true;
    for (const c of this.clients) { try { c.ws.close(); } catch (e) { /* déjà fermé */ } }
    try { this.server && this.server.close(); } catch (e) { /* déjà fermé */ }
    this.send({ c: 'quit' });
    setTimeout(() => { try { this.engine && this.engine.kill(); } catch (e) { /* terminé */ } }, 300);
  }

  /* ───────── Moteur audio (OndaEngine.exe) ───────── */

  startEngine() {
    if (this.stopping) return;
    if (!fs.existsSync(this.enginePath)) { this.engineError = 'Moteur audio introuvable'; this.emit('log', this.engineError + ' : ' + this.enginePath); this.push(); return; }
    const p = spawn(this.enginePath, [], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    this.engine = p;
    this.engineStarted = Date.now();
    this.metersSent = false;
    readline.createInterface({ input: p.stdout }).on('line', line => {
      let m; try { m = JSON.parse(line); } catch (e) { return; }
      this.fromEngine(m);
    });
    p.on('error', e => { this.engineError = e.message; this.emit('log', 'moteur : ' + e.message); });
    p.on('exit', code => {
      this.engine = null; this.engineReady = false;
      if (this.stopping) return;
      this.emit('log', 'moteur arrêté (' + code + '), redémarrage');
      setTimeout(() => this.startEngine(), Date.now() - this.engineStarted < 5000 ? 5000 : 500);
    });
    p.stdin.on('error', () => { /* moteur fermé */ });
  }

  send(cmd) {
    if (!this.engine || !this.engine.stdin.writable) return;
    try { this.engine.stdin.write(JSON.stringify(cmd) + '\n'); } catch (e) { /* moteur fermé */ }
  }

  fromEngine(m) {
    switch (m.t) {
      case 'ready':
        this.engineReady = true; this.engineError = null;
        this.updateMeters();
        break;
      case 'state':
        delete m.t;
        this.audio = m;
        if (m.in) {
          if (this.lastMic != null && this.lastMic !== m.in.mute) this.fire(m.in.mute ? 'micMute' : 'micOpen');
          this.lastMic = m.in.mute;
        }
        this.push();
        this.emit('audio', m);
        break;
      case 'media':
        this.media = { current: m.current, sessions: m.sessions || [], at: Date.now() };
        this.push();
        break;
      case 'icon': {
        const data = 'data:image/png;base64,' + m.png;
        this.icons[m.key] = data;
        this.broadcast({ t: 'icons', icons: { [m.key]: data } });
        break;
      }
      case 'cover':
        this.covers.set(m.id, m.data);
        while (this.covers.size > 12) this.covers.delete(this.covers.keys().next().value);
        const raw = JSON.stringify({ t: 'cover', id: m.id, data: m.data });
        for (const c of this.clients) if (c.auth) c.sendRaw(raw);
        break;
      case 'lv':
        this.levels(m);
        for (const c of this.clients) if (c.auth && c.meters) c.sendRaw(m.raw || (m.raw = JSON.stringify(m)));
        break;
      case 'keys':
        if (m.id) this.broadcast({ t: 'toast', kind: m.ok ? 'ok' : 'error', text: m.ok ? 'Touches envoyées' : 'Combinaison invalide' });
        break;
      case 'log':
        this.emit('log', 'moteur : ' + m.m);
        break;
    }
  }

  updateMeters() {
    const on = this.cfg.duck.on || [...this.clients].some(c => c.auth && c.meters);
    if (on !== this.metersOn || !this.metersSent) { this.metersOn = on; this.metersSent = true; this.send({ c: 'meters', on }); }
  }

  /* ───────── Ducking : la musique baisse quand on parle ───────── */

  levels(m) {
    const d = this.duck, cfg = this.cfg.duck;
    const mic = this.audio && this.audio.in;
    if (!cfg.on || !mic || mic.mute || this.panic) { if (d.active) this.unduck(); d.above = 0; return; }
    const now = Date.now();
    const db = m.i > 0.00001 ? 20 * Math.log10(m.i) : -100;
    if (db > cfg.threshold) {
      d.voice = now;
      if (!d.active) { if (!d.above) d.above = now; if (now - d.above >= 70) this.duckDown(); }
    } else {
      d.above = 0;
      if (d.active && now - d.voice > cfg.release) this.unduck();
    }
  }

  duckDown() {
    const d = this.duck;
    const apps = (this.audio && this.audio.apps) || [];
    d.base = {};
    for (const a of apps) {
      if (!this.cfg.music.includes(a.key) || (this.solo && this.solo.key === a.key)) continue;
      d.base[a.key] = a.vol;
      this.send({ c: 'vol', target: 'app:' + a.key, v: a.vol * this.cfg.duck.amount, ms: 220 });
    }
    d.active = true;
    this.push();
  }

  unduck() {
    const d = this.duck;
    for (const [k, v] of Object.entries(d.base)) this.send({ c: 'vol', target: 'app:' + k, v, ms: 900 });
    d.active = false; d.base = {};
    this.push();
  }

  /** Volume demandé par l'utilisateur, ajusté pour le ducking et la limite du volume général. */
  adjust(target, v) {
    if (target === 'out') return Math.min(v, this.cfg.limit.out);
    if (this.duck.active && target.startsWith('app:')) {
      const k = target.slice(4);
      if (k in this.duck.base) { this.duck.base[k] = v; return v * this.cfg.duck.amount; }
    }
    return v;
  }

  /* ───────── État partagé avec les télécommandes ───────── */

  audioView() {
    const a = this.audio;
    if (!a) return a;
    const self = path.basename(process.execPath).toLowerCase();
    return Object.assign({}, a, {
      apps: (a.apps || []).map(x => {
        if (x.key === self) x = Object.assign({}, x, { name: 'Sons d’Onda', own: true });
        return this.duck.active && x.key in this.duck.base ? Object.assign({}, x, { vol: this.duck.base[x.key], ducked: true }) : x;
      }),
    });
  }

  snapshot() {
    const c = this.cfg;
    return {
      t: 'state',
      name: this.name,
      version: this.version,
      now: Date.now(),
      engine: this.engineReady ? 'ok' : (this.engineError || 'starting'),
      audio: this.audioView(),
      media: this.media,
      scenes: c.scenes,
      macros: c.macros,
      sounds: c.sounds.map(s => ({ id: s.id, name: s.name, icon: s.icon, color: s.color, builtin: s.builtin || null, vol: s.vol, loop: !!s.loop, hotkey: s.hotkey || '' })),
      builtins: Object.entries(BUILTINS).map(([k, b]) => ({ kind: k, name: b[0], icon: b[1], color: b[2] })),
      playing: [...this.playing],
      player: !!this.player,
      voices: this.voices,
      music: c.music,
      hidden: c.hidden,
      order: c.order,
      pins: c.pins,
      duck: Object.assign({}, c.duck, { active: this.duck.active }),
      limit: c.limit,
      live: c.live,
      timer: c.timer,
      soundVol: c.soundVol,
      tts: c.tts,
      deckRev: this.deckRev,
      counters: c.counters,
      autos: c.autos,
      banner: this.banner,
      obs: Object.assign({}, this.obs.state, { on: c.obs.on, host: c.obs.host, port: c.obs.port, hasPass: !!c.obs.pass }),
      tiktok: Object.assign(this.tiktok.view(c.tiktok.keys), { link: this.ttls.ready, live: this.ttls.live, cur: this.ttls.scene, direct: [...DIRECT] }),
      hotkeys: c.hotkeys,
      hotkeyErrors: this.hotkeyErrors,
      panic: !!this.panic,
      solo: this.solo ? this.solo.key : null,
      undo: !!this.undo,
    };
  }

  push() {
    if (this.pushTimer) return;
    this.pushTimer = setTimeout(() => {
      this.pushTimer = null;
      const snap = this.snapshot();
      const raw = JSON.stringify(snap);
      let lite = null;
      for (const c of this.clients) {
        if (!c.auth) continue;
        if (c.readonly) c.sendRaw(lite || (lite = JSON.stringify({ t: 'state', now: snap.now, name: snap.name, audio: snap.audio && { in: snap.audio.in, out: snap.audio.out }, media: snap.media, live: snap.live, timer: snap.timer, panic: snap.panic, banner: snap.banner, counters: snap.counters.filter(x => x.show), obs: { streaming: snap.obs.streaming, recording: snap.obs.recording, scene: snap.obs.scene } })));
        else c.sendRaw(raw);
      }
      this.emit('changed');
    }, 40);
  }

  broadcast(msg) {
    const raw = JSON.stringify(msg);
    for (const c of this.clients) if (c.auth && !c.readonly) c.sendRaw(raw);
  }

  /* ───────── Appairage ───────── */

  addresses() {
    const out = [];
    for (const [name, list] of Object.entries(os.networkInterfaces())) {
      for (const a of list || []) {
        if (a.family !== 'IPv4' || a.internal || /^169\.254\./.test(a.address)) continue;
        const virt = /vEthernet|VirtualBox|VMware|Hyper-V|WSL|Loopback|Tailscale|ZeroTier|Hamachi|vpn/i.test(name);
        const score = (virt ? 0 : 10) + (/^192\.168\./.test(a.address) ? 3 : /^10\./.test(a.address) ? 2 : /^172\.(1[6-9]|2\d|3[01])\./.test(a.address) ? 1 : 0) + (/wi-?fi|wlan|sans fil|ethernet/i.test(name) ? 1 : 0);
        out.push({ ip: a.address, name, score });
      }
    }
    return out.sort((a, b) => b.score - a.score);
  }

  async pairInfo() {
    const ips = this.addresses();
    const best = ips[0] ? ips[0].ip : '127.0.0.1';
    const url = `http://${best}:${this.port}/#p=${this.code}`;
    let qr = '';
    try { qr = await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#0b0a12', light: '#ffffff' } }); } catch (e) { /* QR indisponible */ }
    return {
      t: 'pair', code: this.code, url, qr, port: this.port, ips: ips.map(i => i.ip),
      overlay: `http://127.0.0.1:${this.port}/overlay.html`,
      devices: this.cfg.devices.map(d => ({ id: d.id, name: d.name, created: d.created, seen: d.seen, online: [...this.clients].some(c => c.device === d.id) })),
    };
  }

  async sendPairInfo() {
    const info = await this.pairInfo();
    for (const c of this.clients) if (c.auth && c.local) c.send(info);
  }

  tryPair(c, code, deviceName) {
    const ip = c.ip;
    const f = this.fails.get(ip) || { n: 0, until: 0 };
    if (f.until > Date.now()) return { ok: false, error: 'Trop d’essais. Réessaie dans une minute.' };
    if (!/^\d{6}$/.test(String(code || '')) || !crypto.timingSafeEqual(Buffer.from(String(code)), Buffer.from(this.code))) {
      f.n++;
      if (f.n >= 5) { f.n = 0; f.until = Date.now() + 60000; }
      this.fails.set(ip, f);
      if (++this.failTotal >= 25) { this.failTotal = 0; this.code = this.newCode(); this.sendPairInfo(); }
      return { ok: false, error: 'Code incorrect' };
    }
    this.fails.delete(ip);
    const token = uid(32);
    const dev = { id: uid(6), name: str(deviceName, 40) || 'Appareil', hash: sha(token), created: Date.now(), seen: Date.now() };
    this.cfg.devices.push(dev);
    while (this.cfg.devices.length > 20) this.cfg.devices.shift();
    this.save();
    this.code = this.newCode();
    this.emit('paired', dev);
    return { ok: true, token, device: dev.id };
  }

  /** Jeton valide ? (télécommande appairée, ou interface locale depuis ce PC) */
  checkToken(tok, ip) {
    tok = String(tok || '');
    if (!tok) return null;
    if (tok === this.localToken && isLoopback(ip)) return { local: true };
    const dev = this.cfg.devices.find(d => d.hash === sha(tok));
    return dev ? { device: dev } : null;
  }

  /* ───────── Connexions WebSocket ───────── */

  connect(ws, req) {
    const c = {
      ws, ip: req.socket.remoteAddress || '', auth: false, local: false, readonly: false, meters: false, device: null,
      sendRaw: raw => { if (ws.readyState === 1 && ws.bufferedAmount < 2e6) ws.send(raw); },
    };
    c.send = msg => c.sendRaw(JSON.stringify(msg));
    this.clients.add(c);
    const authTimer = setTimeout(() => { if (!c.auth) ws.close(4001, 'auth'); }, 15000);
    let alive = true;
    ws.on('pong', () => { alive = true; });
    const ping = setInterval(() => { if (!alive) { ws.terminate(); return; } alive = false; try { ws.ping(); } catch (e) { /* fermé */ } }, 15000);
    ws.on('message', (data, isBinary) => {
      if (isBinary) return;
      let m; try { m = JSON.parse(String(data)); } catch (e) { return; }
      if (!m || typeof m !== 'object') return;
      try { c.auth ? (c.readonly ? null : this.command(c, m)) : this.login(c, m); } catch (e) { this.emit('log', 'commande : ' + e.message); }
    });
    ws.on('close', () => {
      clearTimeout(authTimer); clearInterval(ping);
      this.clients.delete(c);
      this.updateMeters();
      this.emitClients();
    });
    c.send({ t: 'hello', app: 'onda', name: this.name, version: this.version, id: this.cfg.id });
  }

  login(c, m) {
    if (m.t === 'auth') {
      if (m.overlay && isLoopback(c.ip)) { c.readonly = true; c.auth = true; c.send({ t: 'auth', ok: true, overlay: true }); for (const [id, data] of this.covers) c.send({ t: 'cover', id, data }); this.push(); return; }
      const ok = this.checkToken(m.token, c.ip);
      if (!ok) { c.send({ t: 'auth', ok: false, error: 'unknown' }); return; }
      if (ok.local) { c.local = true; return this.authed(c); }
      ok.device.seen = Date.now(); this.save();
      c.device = ok.device.id;
      return this.authed(c);
    }
    if (m.t === 'pair') {
      const r = this.tryPair(c, m.code, m.device);
      if (!r.ok) { c.send({ t: 'auth', ok: false, error: r.error }); return; }
      c.device = r.device;
      c.send({ t: 'paired', token: r.token });
      this.authed(c);
      this.sendPairInfo();
    }
  }

  authed(c) {
    c.auth = true;
    c.send({ t: 'auth', ok: true, local: c.local });
    c.send(this.snapshot());
    if (Object.keys(this.icons).length) c.send({ t: 'icons', icons: this.icons });
    for (const [id, data] of this.covers) c.send({ t: 'cover', id, data });
    this.sendDeck(c);
    this.sendImages(c);
    if (c.local) this.pairInfo().then(info => c.send(info));
    this.emitClients();
  }

  emitClients() {
    const remote = [...this.clients].filter(c => c.auth && !c.local && !c.readonly).length;
    this.emit('clients', remote);
    if ([...this.clients].some(c => c.local)) this.sendPairInfo();
  }

  target(t) {
    t = String(t || '');
    if (t === 'out' || t === 'in') return t;
    if (/^app:[^\u0000-\u001f]{1,120}$/.test(t)) return t;
    return null;
  }

  musicKeys() {
    const apps = (this.audio && this.audio.apps) || [];
    return apps.filter(a => this.cfg.music.includes(a.key)).map(a => a.key);
  }

  /* ───────── Actions audio ───────── */

  setVol(target, v, ms) {
    const t = this.target(target);
    if (!t) return;
    this.send({ c: 'vol', target: t, v: this.adjust(t, clamp01(v)), ms: Math.min(10000, Math.max(0, Number(ms) || 0)) });
  }

  setMute(target, v) {
    const t = this.target(target);
    if (t) this.send({ c: 'mute', target: t, v: typeof v === 'boolean' ? v : null });
  }

  sceneItems(items) {
    const out = [];
    const add = (target, it) => {
      if (!it || typeof it !== 'object') return;
      const o = { target };
      if (it.v != null) o.v = this.adjust(target, clamp01(it.v));
      if (typeof it.mute === 'boolean') o.mute = it.mute;
      if (o.v != null || o.mute != null) out.push(o);
    };
    if (items.out) add('out', items.out);
    if (items.in) add('in', items.in);
    if (items.music) for (const k of this.musicKeys()) add('app:' + k, items.music);
    if (items.apps) for (const [k, it] of Object.entries(items.apps)) add('app:' + k, it);
    return out;
  }

  capture(parts) {
    const a = this.audioView() || {};
    const items = {};
    if (parts.out && a.out) items.out = { v: a.out.vol, mute: a.out.mute };
    if (parts.in && a.in) items.in = { v: a.in.vol, mute: a.in.mute };
    if (parts.apps) {
      items.apps = {};
      for (const app of a.apps || []) if (!app.sys) items.apps[app.key] = { v: app.vol, mute: app.mute };
    }
    return items;
  }

  applyScene(s) {
    this.undo = this.capture({ out: true, in: true, apps: true });
    this.send({ c: 'scene', ms: Math.min(10000, Math.max(0, Number(s.fade) || 0)), items: this.sceneItems(s.items || {}) });
    const x = s.extra || {};
    if (x.live === 'start') this.liveStart();
    if (x.live === 'stop') this.liveStop();
    if (x.media === 'play' || x.media === 'pause') this.send({ c: 'media', a: x.media, app: null });
    if (x.sound) this.playSound(x.sound);
    if (x.duck === 'on' || x.duck === 'off') this.setDuck({ on: x.duck === 'on' });
    this.broadcast({ t: 'scene', id: s.id });
    this.fire('scene', { id: s.id });
    this.push();
  }

  restoreUndo() {
    if (!this.undo) return;
    this.send({ c: 'scene', ms: 500, items: this.sceneItems(this.undo) });
    this.undo = null;
    this.push();
  }

  togglePanic(force) {
    const on = typeof force === 'boolean' ? force : !this.panic;
    const a = this.audio || {};
    if (on && !this.panic) {
      this.panic = { in: a.in ? a.in.mute : false, apps: {} };
      if (this.duck.active) this.unduck();
      for (const app of a.apps || []) if (!app.sys) { this.panic.apps[app.key] = app.mute; if (!app.mute) this.setMute('app:' + app.key, true); }
      if (a.in) this.setMute('in', true);
      this.stopSounds();
      this.broadcast({ t: 'toast', kind: 'error', text: 'Coupure d’urgence : micro et sons coupés' });
      this.fire('panic');
    } else if (!on && this.panic) {
      const p = this.panic;
      this.panic = null;
      for (const [k, m] of Object.entries(p.apps)) if (!m) this.setMute('app:' + k, false);
      if (a.in && !p.in) this.setMute('in', false);
      this.broadcast({ t: 'toast', kind: 'ok', text: 'Son rétabli' });
    }
    this.push();
  }

  toggleSolo(key) {
    const a = this.audio || {};
    if (this.solo) {
      const s = this.solo;
      this.solo = null;
      for (const [k, m] of Object.entries(s.apps)) this.setMute('app:' + k, m);
      if (s.key === key || !key) { this.push(); return; }
    }
    const app = (a.apps || []).find(x => x.key === key);
    if (!app) { this.push(); return; }
    this.solo = { key, apps: {} };
    for (const x of a.apps || []) {
      if (x.sys) continue;
      this.solo.apps[x.key] = x.mute;
      this.setMute('app:' + x.key, x.key !== key);
    }
    this.push();
  }

  setDuck(o) {
    const d = this.cfg.duck;
    if (typeof o.on === 'boolean') d.on = o.on;
    if (o.amount != null) d.amount = clamp(o.amount, 0, 0.9, d.amount);
    if (o.threshold != null) d.threshold = clamp(o.threshold, -60, -6, d.threshold);
    if (o.release != null) d.release = clamp(o.release, 200, 5000, d.release);
    if (!d.on && this.duck.active) this.unduck();
    this.save(); this.updateMeters(); this.push();
  }

  liveStart() { if (!this.cfg.live.start) { this.cfg.live.start = Date.now(); this.save(); this.push(); this.fire('liveStart'); } }
  liveStop() {
    if (!this.cfg.live.start) return;
    this.cfg.live.last = Date.now() - this.cfg.live.start;
    this.cfg.live.start = null;
    this.save(); this.push();
    this.fire('liveStop');
  }

  startTimer(sec, label) {
    sec = clamp(sec, 5, 6 * 3600, 300);
    this.cfg.timer = { end: Date.now() + sec * 1000, total: sec * 1000, label: str(label, 40) };
    this.save(); this.armTimer(); this.push();
  }

  cancelTimer() { this.cfg.timer = { end: null, total: 0, label: '' }; clearTimeout(this.timerT); this.save(); this.push(); }

  armTimer() {
    clearTimeout(this.timerT);
    const t = this.cfg.timer;
    if (!t.end) return;
    const left = t.end - Date.now();
    if (left <= 0) { t.end = null; return; }
    this.timerT = setTimeout(() => {
      const label = t.label;
      t.end = null; this.save(); this.push();
      this.broadcast({ t: 'alarm', text: label ? 'Minuteur terminé : ' + label : 'Minuteur terminé' });
      this.fire('timerEnd');
    }, Math.min(left, 2 ** 31 - 1));
  }

  /* ───────── Table de sons et voix (lecteur Electron) ───────── */

  setPlayer(fn) { this.player = fn; this.push(); }

  playerEvent(ev) {
    if (!ev || typeof ev !== 'object') return;
    if (ev.t === 'playing') { this.playing = new Set((ev.ids || []).map(String)); this.push(); }
    if (ev.t === 'voices') { this.voices = (ev.list || []).slice(0, 60).map(v => ({ name: str(v.name, 80), lang: str(v.lang, 12) })); this.push(); }
    if (ev.t === 'error') this.broadcast({ t: 'toast', kind: 'error', text: str(ev.text, 120) || 'Lecture impossible' });
  }

  toPlayer(msg) {
    if (!this.player) { this.broadcast({ t: 'toast', kind: 'error', text: 'Les sons se jouent depuis l’appli Onda du PC' }); return false; }
    try { this.player(msg); return true; } catch (e) { return false; }
  }

  playSound(id) {
    const s = this.cfg.sounds.find(x => x.id === id);
    if (!s || this.panic) return;
    if (this.playing.has(s.id) && s.loop) { this.toPlayer({ t: 'stop', id: s.id }); return; }
    this.toPlayer({ t: 'play', id: s.id, builtin: s.builtin || null, file: s.file || null, vol: clamp01(s.vol == null ? 1 : s.vol), loop: !!s.loop });
  }

  stopSounds(id) { if (this.player) this.toPlayer({ t: 'stop', id: id || null }); }

  say(text) {
    text = str(text, 300);
    if (!text || this.panic) return;
    const t = this.cfg.tts;
    this.toPlayer({ t: 'say', text, voice: t.voice, rate: clamp(t.rate, 0.5, 2, 1), vol: clamp01(t.vol) * this.cfg.soundVol });
  }

  saveSoundFile(buf, ext, name) {
    fs.mkdirSync(this.soundDir, { recursive: true });
    if (this.cfg.sounds.length >= 60) throw new Error('60 sons maximum');
    const id = uid(6);
    const file = id + '.' + ext;
    fs.writeFileSync(path.join(this.soundDir, file), buf);
    const s = { id, name: str(name, 32) || 'Son', icon: 'music', color: COLORS[this.cfg.sounds.length % COLORS.length], file, vol: 1, loop: false };
    this.cfg.sounds.push(s);
    this.save(); this.push();
    return s;
  }

  /* ───────── Macros ───────── */

  cleanSteps(steps) {
    const out = [];
    for (const s of Array.isArray(steps) ? steps.slice(0, 32) : []) {
      if (!s || !STEP_TYPES.includes(s.t)) continue;
      const o = { t: s.t };
      if (s.t === 'keys') { o.combo = str(s.combo, 60).toLowerCase(); if (!/^[a-z0-9+*./\- ]+$/.test(o.combo)) continue; }
      if (s.t === 'wait') o.ms = clamp(s.ms, 50, 30000, 500);
      if (s.t === 'scene' || s.t === 'sound') o.id = str(s.id, 40);
      if (s.t === 'mic' || s.t === 'panic' || s.t === 'duck') o.v = ['on', 'off', 'toggle'].includes(s.v) ? s.v : 'toggle';
      if (s.t === 'media') o.a = ['toggle', 'play', 'pause', 'next', 'prev'].includes(s.a) ? s.a : 'toggle';
      if (s.t === 'live') o.a = ['start', 'stop', 'toggle'].includes(s.a) ? s.a : 'toggle';
      if (s.t === 'tts') { o.text = str(s.text, 300); if (!o.text) continue; }
      if (s.t === 'vol') { o.target = s.target === 'music' ? 'music' : this.target(s.target); if (!o.target) continue; o.v = clamp01(s.v); o.ms = clamp(s.ms, 0, 10000, 600); }
      if (s.t === 'macro') o.id = str(s.id, 40);
      if (s.t === 'mute') { o.target = s.target === 'music' ? 'music' : this.target(s.target); if (!o.target) continue; o.v = onoff(s.v); }
      if (s.t === 'volStep') { o.target = s.target === 'music' ? 'music' : this.target(s.target); if (!o.target) continue; o.d = clamp(s.d, -0.5, 0.5, 0.05); }
      if (s.t === 'device') { o.id = str(s.id, 200); if (!o.id) continue; }
      if (s.t === 'open') { o.path = str(s.path, 300); if (!o.path) continue; }
      if (s.t === 'url') { o.url = str(s.url, 500); if (!/^https?:\/\//i.test(o.url)) continue; }
      if (s.t === 'text') { o.text = String(s.text == null ? '' : s.text).replace(/[\u0000-\u0008\u000b-\u001f]/g, '').slice(0, 1000); if (!o.text) continue; }
      if (s.t === 'http') { o.method = ['GET', 'POST', 'PUT'].includes(s.method) ? s.method : 'GET'; o.url = str(s.url, 500); if (!/^https?:\/\//i.test(o.url)) continue; o.body = String(s.body == null ? '' : s.body).slice(0, 2000); }
      if (s.t === 'counter') { o.id = str(s.id, 40); o.op = ['inc', 'dec', 'reset', 'set'].includes(s.op) ? s.op : 'inc'; o.n = Math.round(clamp(s.n, -1e6, 1e6, 1)); }
      if (s.t === 'overlay') { o.text = str(s.text, 120); o.ms = clamp(s.ms, 0, 3600000, 5000); }
      if (s.t === 'timer') { o.a = s.a === 'cancel' ? 'cancel' : 'start'; o.sec = clamp(s.sec, 5, 6 * 3600, 300); o.label = str(s.label, 40); }
      if (s.t === 'obs') { o.a = OBS_ACTS.includes(s.a) ? s.a : 'scene'; o.name = str(s.name, 100); o.scene = str(s.scene, 100); o.v = onoff(s.v); }
      if (s.t === 'tiktok') { o.a = s.a === 'scene' || TIKTOK_ACTS.some(x => x[0] === s.a) ? s.a : 'highlight'; if (o.a === 'scene') { o.scene = str(s.scene, 60); if (Number.isInteger(s.i)) o.i = Math.round(clamp(s.i, 0, 39, 0)); } }
      if (s.t === 'system') o.a = ['lock', 'screenshot', 'snip', 'desktop', 'taskmgr', 'calc', 'explorer'].includes(s.a) ? s.a : 'screenshot';
      if (s.t === 'randomSound') o.ids = (Array.isArray(s.ids) ? s.ids : []).slice(0, 60).map(x => str(x, 40)).filter(Boolean);
      if (s.t === 'page' || s.t === 'profile') { o.id = str(s.id, 16); if (!o.id) continue; }
      out.push(o);
    }
    return out;
  }

  runMacro(id) {
    const mc = this.cfg.macros.find(x => x.id === id);
    if (mc) this.runSteps('m:' + id, mc.steps || [], { t: 'macro', id });
  }

  // Exécute une suite d'étapes ; relancer une suite avec attentes pendant qu'elle tourne l'arrête
  runSteps(key, steps, ev) {
    const prev = this.macroRuns.get(key);
    if (prev) { prev.cancel = true; this.macroRuns.delete(key); if (ev) this.broadcast(Object.assign({ running: false }, ev)); return; }
    if (!steps || !steps.length) return;
    const run = { cancel: false };
    if (steps.some(s => s.t === 'wait')) this.macroRuns.set(key, run);
    if (ev) this.broadcast(Object.assign({ running: true }, ev));
    let i = 0;
    const next = () => {
      if (run.cancel) return;
      if (i >= steps.length) { this.macroRuns.delete(key); if (ev) this.broadcast(Object.assign({ running: false }, ev)); return; }
      const s = steps[i++];
      if (s.t === 'wait') { setTimeout(next, s.ms); return; }
      try { this.step(s); } catch (e) { this.emit('log', 'étape : ' + e.message); }
      setTimeout(next, s.t === 'keys' || s.t === 'text' ? 90 : 30);
    };
    next();
  }

  findKey(id) {
    for (const p of this.cfg.deck.profiles) for (const g of p.pages) for (const k of g.keys) if (k.id === id) return k;
    return null;
  }

  runKey(id, hold) {
    const k = this.findKey(id);
    if (k) this.runSteps('k:' + id + (hold ? ':h' : ''), hold ? k.hold : k.steps, { t: 'key', id });
  }

  curOf(target) {
    const a = this.audioView() || {};
    if (target === 'out') return a.out || null;
    if (target === 'in') return a.in || null;
    return (a.apps || []).find(x => 'app:' + x.key === target) || null;
  }

  targetsOf(t) { return t === 'music' ? this.musicKeys().map(k => 'app:' + k) : [t]; }

  step(s) {
    const a = this.audio || {};
    const flip = (v, cur) => (v === 'on' ? true : v === 'off' ? false : !cur);
    switch (s.t) {
      case 'keys': this.send({ c: 'keys', combo: s.combo }); break;
      case 'scene': { const sc = this.cfg.scenes.find(x => x.id === s.id); if (sc) this.applyScene(sc); break; }
      case 'sound': this.playSound(s.id); break;
      case 'stopSounds': this.stopSounds(); break;
      case 'mic': if (a.in) this.setMute('in', s.v === 'on' ? false : s.v === 'off' ? true : !a.in.mute); break;
      case 'media': this.send({ c: 'media', a: s.a, app: null }); break;
      case 'tts': this.say(s.text); break;
      case 'live': if (s.a === 'start' || (s.a === 'toggle' && !this.cfg.live.start)) this.liveStart(); else this.liveStop(); break;
      case 'panic': this.togglePanic(flip(s.v, !!this.panic)); break;
      case 'duck': this.setDuck({ on: flip(s.v, this.cfg.duck.on) }); break;
      case 'vol':
        if (s.target === 'music') for (const k of this.musicKeys()) this.setVol('app:' + k, s.v, s.ms);
        else this.setVol(s.target, s.v, s.ms);
        break;
      case 'macro': if (this.firing < 4) { this.firing++; try { this.runMacro(s.id); } finally { this.firing--; } } break;
      case 'mute': for (const t of this.targetsOf(s.target)) { const cur = this.curOf(t); if (cur) this.setMute(t, flip(s.v, cur.mute)); } break;
      case 'volStep': for (const t of this.targetsOf(s.target)) { const cur = this.curOf(t); if (cur) this.setVol(t, clamp01(cur.vol + s.d), 150); } break;
      case 'device': this.send({ c: 'default', id: s.id }); break;
      case 'open': this.openPath(s.path); break;
      case 'url': this.openUrl(s.url); break;
      case 'text': this.typeText(s.text); break;
      case 'http': this.httpCall(s); break;
      case 'counter': this.counterOp(s.id, s.op, s.n); break;
      case 'overlay': this.showBanner(s.text, s.ms); break;
      case 'timer': if (s.a === 'cancel') this.cancelTimer(); else this.startTimer(s.sec, s.label); break;
      case 'obs': this.obs.action(s).catch(e => this.broadcast({ t: 'toast', kind: 'error', text: 'OBS : ' + e.message })); break;
      case 'system': this.system(s.a); break;
      case 'tiktok': this.tiktokStep(s); break;
      case 'randomSound': {
        const ids = this.cfg.sounds.map(x => x.id);
        const pool = s.ids && s.ids.length ? s.ids.filter(id => ids.includes(id)) : ids;
        if (pool.length) this.playSound(pool[Math.floor(Math.random() * pool.length)]);
        break;
      }
      case 'undo': this.restoreUndo(); break;
    }
  }

  /* ───────── Actions « Stream Deck » vers le PC ───────── */

  openPath(p) {
    if (this.host.openPath) { this.host.openPath(p).then(err => { if (err) this.broadcast({ t: 'toast', kind: 'error', text: 'Ouverture impossible : ' + err }); }); return; }
    try { spawn('explorer.exe', [p], { detached: true, stdio: 'ignore' }).unref(); } catch (e) { this.broadcast({ t: 'toast', kind: 'error', text: 'Ouverture impossible' }); }
  }

  openUrl(u) {
    if (this.host.openUrl) { this.host.openUrl(u); return; }
    try { spawn('explorer.exe', [u], { detached: true, stdio: 'ignore' }).unref(); } catch (e) { /* */ }
  }

  typeText(text) {
    const cb = this.host.clipboard;
    if (!cb) { this.broadcast({ t: 'toast', kind: 'error', text: 'La saisie de texte passe par l’appli Onda du PC' }); return; }
    const old = cb.read();
    cb.write(text);
    setTimeout(() => this.send({ c: 'keys', combo: 'ctrl+v' }), 40);
    setTimeout(() => cb.write(old), 900);
  }

  httpCall(s) {
    const json = /^\s*[[{]/.test(s.body || '');
    const opt = { method: s.method, headers: {}, signal: AbortSignal.timeout(8000) };
    if (s.method !== 'GET' && s.body) { opt.body = s.body; opt.headers['Content-Type'] = json ? 'application/json' : 'text/plain; charset=utf-8'; }
    fetch(s.url, opt)
      .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); })
      .catch(e => this.broadcast({ t: 'toast', kind: 'error', text: 'Requête web : ' + (e.name === 'TimeoutError' ? 'pas de réponse' : e.message) }));
  }

  system(a) {
    const keys = { screenshot: 'win+printscreen', snip: 'win+shift+s', desktop: 'win+d', taskmgr: 'ctrl+shift+esc', explorer: 'win+e' };
    if (keys[a]) { this.send({ c: 'keys', combo: keys[a] }); return; }
    const run = (cmd, args) => { try { spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true }).unref(); } catch (e) { /* */ } };
    if (a === 'lock') run('rundll32.exe', ['user32.dll,LockWorkStation']);
    if (a === 'calc') run('calc.exe', []);
  }

  /* ───────── Bandeau d'incrustation ───────── */

  showBanner(text, ms) {
    clearTimeout(this.bannerT);
    text = str(text, 120);
    this.banner = text ? { text, until: ms ? Date.now() + ms : 0, id: uid(3) } : null;
    if (text && ms) this.bannerT = setTimeout(() => { this.banner = null; this.push(); }, ms);
    this.push();
  }

  /* ───────── Compteurs ───────── */

  cleanCounter(x) {
    x = x || {};
    return { id: idOf(x.id) || uid(5), name: str(x.name, 24) || 'Compteur', v: Math.round(clamp(x.v, -1e9, 1e9, 0)), goal: Math.round(clamp(x.goal, 0, 1e9, 0)), icon: icon(x.icon || 'hash'), color: color(x.color), show: x.show !== false };
  }

  counterOp(id, op, n) {
    const c = this.cfg.counters.find(x => x.id === id);
    if (!c) return;
    const old = c.v;
    n = Math.round(Number(n) || 0);
    if (op === 'inc') c.v += n || 1;
    else if (op === 'dec') c.v -= n || 1;
    else if (op === 'reset') c.v = 0;
    else if (op === 'set') c.v = n;
    if (c.v === old) return;
    this.save(); this.push();
    this.fire('counter', { id, old, v: c.v });
  }

  /* ───────── Automatisations ───────── */

  cleanAuto(x) {
    x = x || {};
    const t = x.trig || {};
    const trig = { t: TRIGGERS.includes(t.t) ? t.t : 'liveStart' };
    if (trig.t === 'every') { trig.min = clamp(t.min, 1, 720, 15); trig.liveOnly = t.liveOnly !== false; }
    if (trig.t === 'clock') trig.time = /^([01]\d|2[0-3]):[0-5]\d$/.test(t.time) ? t.time : '20:00';
    if (trig.t === 'counter') { trig.id = str(t.id, 40); trig.at = Math.round(clamp(t.at, -1e9, 1e9, 10)); trig.repeat = !!t.repeat; }
    if (trig.t === 'scene') trig.id = str(t.id, 40);
    if (trig.t === 'obsScene') trig.name = str(t.name, 100);
    return { id: idOf(x.id) || uid(5), name: str(x.name, 40) || 'Automatisation', on: x.on !== false, trig, steps: this.cleanSteps(x.steps) };
  }

  fire(t, data) {
    if (this.firing > 3) return;
    for (const a of this.cfg.autos) {
      if (!a.on || a.trig.t !== t) continue;
      const g = a.trig;
      if (t === 'scene' && g.id && g.id !== data.id) continue;
      if (t === 'obsScene' && g.name && g.name !== data.name) continue;
      if (t === 'counter') {
        if (g.id !== data.id) continue;
        const hit = g.repeat && g.at > 0 ? Math.floor(data.v / g.at) > Math.floor(data.old / g.at) : data.old < g.at && data.v >= g.at;
        if (!hit) continue;
      }
      this.runAuto(a);
    }
  }

  runAuto(a) {
    this.firing++;
    try { this.autoLast.set(a.id, Date.now()); this.runSteps('a:' + a.id, a.steps, { t: 'auto', id: a.id }); } finally { this.firing--; }
  }

  tickAutos() {
    const now = Date.now();
    const d = new Date(now);
    const hm = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    for (const a of this.cfg.autos) {
      if (!a.on) continue;
      const g = a.trig, last = this.autoLast.get(a.id) || 0;
      if (g.t === 'every') {
        const live = this.cfg.live.start;
        if (g.liveOnly && !live) continue;
        const ref = Math.max(last, g.liveOnly ? live : this.started);
        if (now - ref >= g.min * 60000) this.runAuto(a);
      } else if (g.t === 'clock' && hm === g.time && now - last > 70000) this.runAuto(a);
    }
  }

  /* ───────── Deck : profils, pages, touches ───────── */

  cleanDeck(d) {
    d = d || {};
    const out = { cols: Math.round(clamp(d.cols, 0, 10, 0)), profiles: [] };
    const used = new Set();
    const uniq = v => { let id = idOf(v); while (!id || used.has(id)) id = uid(5); used.add(id); return id; };
    for (const p of Array.isArray(d.profiles) ? d.profiles.slice(0, 12) : []) {
      if (!p) continue;
      const P = { id: uniq(p.id), name: str(p.name, 24) || 'Profil', icon: icon(p.icon || 'deck'), pages: [] };
      for (const g of Array.isArray(p.pages) ? p.pages.slice(0, 24) : []) {
        if (!g) continue;
        const G = { id: uniq(g.id), name: str(g.name, 24) || 'Page', keys: [] };
        for (const k of Array.isArray(g.keys) ? g.keys.slice(0, 80) : []) if (k) G.keys.push(this.cleanKey(k, uniq));
        P.pages.push(G);
      }
      if (!P.pages.length) P.pages.push({ id: uniq(), name: 'Page 1', keys: [] });
      out.profiles.push(P);
    }
    if (!out.profiles.length) return defaultDeck();
    return out;
  }

  cleanKey(k, uniq) {
    const o = { id: uniq(k.id), label: str(k.label, 28), icon: icon(k.icon || 'star'), color: color(k.color), size: KEY_SIZES.includes(k.size) ? k.size : '1', steps: this.cleanSteps(k.steps), hold: this.cleanSteps(k.hold) };
    if (k.emoji) o.emoji = Array.from(str(k.emoji, 24)).slice(0, 6).join('');
    if (k.img) { const id = this.storeImage(k.img); if (id) o.img = id; }
    if (k.state) o.state = str(k.state, 140);
    if (k.hideLabel) o.hideLabel = true;
    if (k.confirm) o.confirm = true;
    if (k.hotkey) o.hotkey = accel(k.hotkey);
    return o;
  }

  storeImage(v) {
    v = String(v || '');
    if (this.cfg.images[v]) return v;
    if (!/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(v) || v.length > 160000) return '';
    const id = 'i' + sha(v).slice(0, 12);
    if (!this.cfg.images[id]) { this.cfg.images[id] = v; this.imagesDirty = true; }
    return id;
  }

  gcImages() {
    const used = new Set();
    for (const p of this.cfg.deck.profiles) for (const g of p.pages) for (const k of g.keys) if (k.img) used.add(k.img);
    for (const id of Object.keys(this.cfg.images)) if (!used.has(id)) { delete this.cfg.images[id]; this.imagesDirty = true; }
  }

  sendDeck(c) {
    const raw = JSON.stringify({ t: 'deck', deck: this.cfg.deck, rev: this.deckRev });
    if (c) c.sendRaw(raw); else for (const x of this.clients) if (x.auth && !x.readonly) x.sendRaw(raw);
  }

  sendImages(c) {
    const raw = JSON.stringify({ t: 'images', images: this.cfg.images });
    if (c) c.sendRaw(raw); else for (const x of this.clients) if (x.auth && !x.readonly) x.sendRaw(raw);
  }

  setDeck(deck, local) {
    const hot = new Map();
    for (const p of this.cfg.deck.profiles) for (const g of p.pages) for (const k of g.keys) if (k.hotkey) hot.set(k.id, k.hotkey);
    this.imagesDirty = false;
    const d = this.cleanDeck(deck);
    if (!local) for (const p of d.profiles) for (const g of p.pages) for (const k of g.keys) { if (hot.has(k.id)) k.hotkey = hot.get(k.id); else delete k.hotkey; }
    this.cfg.deck = d;
    this.gcImages();
    this.deckRev++;
    this.save();
    this.emitHotkeys();
    if (this.imagesDirty) this.sendImages();
    this.sendDeck();
    this.push();
  }

  /* ───────── Sauvegarde / restauration ───────── */

  exportData() {
    const c = JSON.parse(JSON.stringify(this.cfg));
    delete c.devices; delete c.id; delete c.port;
    if (c.obs) c.obs.pass = '';
    return { app: 'onda', format: 1, version: this.version, exported: new Date().toISOString(), cfg: c };
  }

  importData(data) {
    if (!data || data.app !== 'onda' || !data.cfg || typeof data.cfg !== 'object' || Array.isArray(data.cfg)) throw new Error('Fichier de sauvegarde Onda invalide');
    const keep = { id: this.cfg.id, port: this.cfg.port, devices: this.cfg.devices };
    const next = Object.assign({}, data.cfg, keep);
    if (next.obs && typeof next.obs === 'object' && !next.obs.pass) next.obs.pass = this.cfg.obs.pass;
    fs.writeFileSync(this.file, JSON.stringify(next, null, 2));
    this.load();
    this.obs.configure(this.cfg.obs);
    this.deckRev++;
    this.emitHotkeys();
    this.sendImages();
    this.sendDeck();
    this.push();
  }

  /* ───────── Raccourcis clavier globaux du PC ───────── */

  emitHotkeys() {
    const list = [];
    const h = this.cfg.hotkeys;
    for (const k of ['mic', 'panic', 'duck', 'live', 'stop']) if (h[k]) list.push({ accel: h[k], act: { t: k } });
    for (const s of this.cfg.scenes) if (s.hotkey) list.push({ accel: s.hotkey, act: { t: 'scene', id: s.id } });
    for (const s of this.cfg.sounds) if (s.hotkey) list.push({ accel: s.hotkey, act: { t: 'sound', id: s.id } });
    for (const s of this.cfg.macros) if (s.hotkey) list.push({ accel: s.hotkey, act: { t: 'macro', id: s.id } });
    for (const p of this.cfg.deck.profiles) for (const g of p.pages) for (const k of g.keys) if (k.hotkey) list.push({ accel: k.hotkey, act: { t: 'key', id: k.id } });
    this.emit('hotkeys', list);
  }

  hotkeyResult(failed) { this.hotkeyErrors = (failed || []).slice(0, 40); this.push(); }

  runAction(act) {
    const a = this.audio || {};
    switch (act.t) {
      case 'mic': if (a.in) this.setMute('in', !a.in.mute); break;
      case 'panic': this.togglePanic(); break;
      case 'duck': this.setDuck({ on: !this.cfg.duck.on }); break;
      case 'live': if (this.cfg.live.start) this.liveStop(); else this.liveStart(); break;
      case 'stop': this.stopSounds(); break;
      case 'scene': { const s = this.cfg.scenes.find(x => x.id === act.id); if (s) this.applyScene(s); break; }
      case 'sound': this.playSound(act.id); break;
      case 'macro': this.runMacro(act.id); break;
      case 'key': this.runKey(act.id, false); break;
    }
  }

  /* ───────── Commandes des télécommandes ───────── */

  command(c, m) {
    const cfg = this.cfg;
    switch (m.t) {
      case 'vol': this.setVol(m.target, m.v, m.ms); break;
      case 'mute': {
        const t = this.target(m.target);
        if (!t) break;
        if (this.panic && m.v === false) this.panic = null;
        this.setMute(t, typeof m.v === 'boolean' ? m.v : null);
        if (this.panic) this.push();
        break;
      }
      case 'default': if (typeof m.id === 'string' && m.id.length < 200) this.send({ c: 'default', id: m.id }); break;
      case 'media': {
        if (!['toggle', 'play', 'pause', 'next', 'prev', 'stop', 'seek', 'shuffle', 'repeat'].includes(m.a)) break;
        const o = { c: 'media', a: m.a, app: typeof m.app === 'string' ? m.app.slice(0, 200) : null };
        if (m.a === 'seek') o.pos = clamp(m.pos, 0, 86400, 0);
        this.send(o);
        break;
      }
      case 'meters': c.meters = !!m.on; this.updateMeters(); break;
      case 'scene.apply': { const s = cfg.scenes.find(x => x.id === m.id); if (s) this.applyScene(s); break; }
      case 'undo': this.restoreUndo(); break;
      case 'scene.save': {
        const s = m.scene || {};
        let sc = cfg.scenes.find(x => x.id === s.id);
        if (!sc) { if (cfg.scenes.length >= 24) break; sc = { id: uid(5), icon: 'star', color: 'aqua', fade: 800, items: {} }; cfg.scenes.push(sc); }
        if (s.name != null) sc.name = str(s.name, 32) || 'Scène';
        if (s.icon != null) sc.icon = icon(s.icon);
        if (s.color != null) sc.color = color(s.color);
        if (s.fade != null) sc.fade = clamp(s.fade, 0, 10000, 800);
        if (s.capture) sc.items = this.capture(s.capture);
        else if (s.items && typeof s.items === 'object') sc.items = JSON.parse(JSON.stringify(s.items));
        if (s.extra && typeof s.extra === 'object') {
          const x = {};
          if (['start', 'stop'].includes(s.extra.live)) x.live = s.extra.live;
          if (['play', 'pause'].includes(s.extra.media)) x.media = s.extra.media;
          if (['on', 'off'].includes(s.extra.duck)) x.duck = s.extra.duck;
          if (s.extra.sound) x.sound = str(s.extra.sound, 40);
          sc.extra = x;
        }
        if (c.local && s.hotkey != null) { sc.hotkey = accel(s.hotkey); this.emitHotkeys(); }
        if (!sc.name) sc.name = 'Scène';
        this.save(); this.push();
        break;
      }
      case 'scene.delete': cfg.scenes = cfg.scenes.filter(x => x.id !== m.id); this.save(); this.emitHotkeys(); this.push(); break;
      case 'scene.reset': cfg.scenes = JSON.parse(JSON.stringify(DEFAULT_SCENES)); this.save(); this.emitHotkeys(); this.push(); break;
      case 'scene.move': case 'macro.move': case 'sound.move': {
        const list = m.t === 'scene.move' ? cfg.scenes : m.t === 'macro.move' ? cfg.macros : cfg.sounds;
        const i = list.findIndex(x => x.id === m.id), j = clamp(m.to, 0, list.length - 1, i);
        if (i < 0 || i === j) break;
        list.splice(j, 0, list.splice(i, 1)[0]);
        this.save(); this.push();
        break;
      }
      // Macros (anciens « raccourcis »)
      case 'macro.save': {
        const s = m.macro || {};
        let mc = cfg.macros.find(x => x.id === s.id);
        if (!mc) { if (cfg.macros.length >= 48) break; mc = { id: uid(5) }; cfg.macros.push(mc); }
        mc.name = str(s.name, 32) || 'Action';
        mc.icon = icon(s.icon || 'bolt');
        mc.color = color(s.color);
        mc.steps = this.cleanSteps(s.steps);
        if (c.local && s.hotkey != null) { mc.hotkey = accel(s.hotkey); this.emitHotkeys(); }
        this.save(); this.push();
        break;
      }
      case 'macro.delete': cfg.macros = cfg.macros.filter(x => x.id !== m.id); cfg.pins = cfg.pins.filter(p => p !== 'macro:' + m.id); this.save(); this.emitHotkeys(); this.push(); break;
      case 'macro.run': this.runMacro(m.id); break;
      case 'shortcut.run': this.runMacro(m.id); break;
      // Sons
      case 'sound.play': this.playSound(m.id); break;
      case 'sound.stop': this.stopSounds(m.id ? str(m.id, 40) : null); break;
      case 'sound.add': {
        if (!BUILTINS[m.kind] || cfg.sounds.length >= 60) break;
        const s = this.builtinSound(m.kind);
        if (cfg.sounds.some(x => x.id === s.id)) s.id = 'b-' + m.kind + '-' + uid(3);
        cfg.sounds.push(s); this.save(); this.push();
        break;
      }
      case 'sound.save': {
        const s = m.sound || {};
        const x = cfg.sounds.find(z => z.id === s.id);
        if (!x) break;
        if (s.name != null) x.name = str(s.name, 32) || x.name;
        if (s.icon != null) x.icon = icon(s.icon);
        if (s.color != null) x.color = color(s.color);
        if (s.vol != null) x.vol = clamp01(s.vol);
        if (s.loop != null) x.loop = !!s.loop;
        if (c.local && s.hotkey != null) { x.hotkey = accel(s.hotkey); this.emitHotkeys(); }
        this.save(); this.push();
        break;
      }
      case 'sound.delete': {
        const x = cfg.sounds.find(z => z.id === m.id);
        if (!x) break;
        this.stopSounds(x.id);
        if (x.file) { try { fs.unlinkSync(path.join(this.soundDir, path.basename(x.file))); } catch (e) { /* déjà supprimé */ } }
        cfg.sounds = cfg.sounds.filter(z => z !== x);
        cfg.pins = cfg.pins.filter(p => p !== 'sound:' + x.id);
        this.save(); this.emitHotkeys(); this.push();
        break;
      }
      case 'sound.vol': cfg.soundVol = clamp01(m.v); this.save(); this.push(); if (this.player) this.toPlayer({ t: 'master', vol: cfg.soundVol }); break;
      case 'tts.say': this.say(m.text); break;
      case 'tts.stop': if (this.player) this.toPlayer({ t: 'hush' }); break;
      case 'tts.set': {
        const t = cfg.tts;
        if (m.voice != null) t.voice = str(m.voice, 80);
        if (m.rate != null) t.rate = clamp(m.rate, 0.5, 2, 1);
        if (m.vol != null) t.vol = clamp01(m.vol);
        this.save(); this.push();
        break;
      }
      case 'pin.toggle': {
        const p = str(m.pin, 60);
        if (!/^(sound|macro):/.test(p)) break;
        cfg.pins = cfg.pins.includes(p) ? cfg.pins.filter(x => x !== p) : cfg.pins.concat(p).slice(-8);
        this.save(); this.push();
        break;
      }
      // Direct
      case 'panic': this.togglePanic(typeof m.v === 'boolean' ? m.v : undefined); break;
      case 'solo': this.toggleSolo(str(m.key, 120).toLowerCase() || null); break;
      case 'duck': this.setDuck(m); break;
      case 'limit': cfg.limit.out = clamp(m.out, 0.1, 1, 1); this.save(); if (this.audio && this.audio.out && this.audio.out.vol > cfg.limit.out) this.setVol('out', cfg.limit.out, 300); this.push(); break;
      case 'live.start': this.liveStart(); break;
      case 'live.stop': this.liveStop(); break;
      case 'timer.start': this.startTimer(m.sec, m.label); break;
      case 'timer.cancel': this.cancelTimer(); break;
      // Stream Deck
      case 'deck.set': if (m.deck && typeof m.deck === 'object') this.setDeck(m.deck, c.local); break;
      case 'deck.reset': this.setDeck(defaultDeck(), c.local); break;
      case 'key.run': this.runKey(str(m.id, 16), !!m.hold); break;
      case 'steps.run': this.runSteps('t:' + uid(4), this.cleanSteps(m.steps)); break;
      // Compteurs
      case 'counter.save': {
        const x = this.cleanCounter(m.counter);
        const i = cfg.counters.findIndex(z => z.id === x.id);
        if (i >= 0) cfg.counters[i] = x; else if (cfg.counters.length < 24) cfg.counters.push(x); else break;
        this.save(); this.push();
        break;
      }
      case 'counter.delete': cfg.counters = cfg.counters.filter(z => z.id !== m.id); this.save(); this.push(); break;
      case 'counter.op': this.counterOp(str(m.id, 40), m.op, m.n); break;
      // Automatisations
      case 'auto.save': {
        const x = this.cleanAuto(m.auto);
        const i = cfg.autos.findIndex(z => z.id === x.id);
        if (i >= 0) cfg.autos[i] = x; else if (cfg.autos.length < 40) cfg.autos.push(x); else break;
        this.autoLast.delete(x.id);
        this.save(); this.push();
        break;
      }
      case 'auto.delete': cfg.autos = cfg.autos.filter(z => z.id !== m.id); this.save(); this.push(); break;
      case 'auto.toggle': { const a = cfg.autos.find(z => z.id === m.id); if (a) { a.on = !!m.on; this.autoLast.delete(a.id); this.save(); this.push(); } break; }
      case 'auto.run': { const a = cfg.autos.find(z => z.id === m.id); if (a) this.runAuto(a); break; }
      // Bandeau
      case 'banner.show': this.showBanner(m.text, clamp(m.ms, 0, 3600000, 0)); break;
      case 'banner.hide': this.showBanner('', 0); break;
      // OBS
      case 'obs.set': {
        const o = cfg.obs;
        if (typeof m.on === 'boolean') o.on = m.on;
        if (m.host != null) o.host = str(m.host, 100).replace(/[^A-Za-z0-9.:\-\[\]]/g, '') || '127.0.0.1';
        if (m.port != null) o.port = Math.round(clamp(m.port, 1, 65535, 4455));
        if (m.pass != null) o.pass = String(m.pass).slice(0, 200);
        this.save(); this.obs.configure(o); this.push();
        break;
      }
      case 'obs.action': { const st = this.cleanSteps([Object.assign({}, m.step, { t: 'obs' })])[0]; if (st) this.step(st); break; }
      case 'obs.refresh': this.obs.refresh(); break;
      case 'tiktok.refresh': this.tiktok.refresh(true); this.push(); break;
      case 'tiktok.key': {
        const id = str(m.id, 80), combo = str(m.combo, 60).toLowerCase().replace(/\s/g, '');
        if (!id || !(TIKTOK_ACTS.some(x => x[0] === id) || id.startsWith('scene:'))) break;
        if (combo && !/^[a-z0-9]+(\+[a-z0-9]+){0,4}$/.test(combo)) break;
        if (combo) this.cfg.tiktok.keys[id] = combo; else delete this.cfg.tiktok.keys[id];
        this.save(); this.push();
        break;
      }
      // Sauvegarde
      case 'config.export': c.send({ t: 'export', data: this.exportData() }); break;
      case 'config.import':
        try { this.importData(m.data); this.broadcast({ t: 'toast', kind: 'ok', text: 'Configuration importée' }); } catch (e) { c.send({ t: 'toast', kind: 'error', text: e.message }); }
        break;
      case 'hotkey.set': {
        if (!c.local) break;
        if (Object.prototype.hasOwnProperty.call(cfg.hotkeys, m.key)) { cfg.hotkeys[m.key] = accel(m.accel); this.save(); this.emitHotkeys(); this.push(); }
        break;
      }
      // Applications
      case 'music.toggle': {
        const k = str(m.key, 120).toLowerCase();
        if (!k) break;
        cfg.music = cfg.music.includes(k) ? cfg.music.filter(x => x !== k) : cfg.music.concat(k);
        this.save(); this.push();
        break;
      }
      case 'app.hide': {
        const k = str(m.key, 120).toLowerCase();
        if (!k) break;
        cfg.hidden = m.hidden ? [...new Set(cfg.hidden.concat(k))] : cfg.hidden.filter(x => x !== k);
        this.save(); this.push();
        break;
      }
      case 'app.order': if (Array.isArray(m.order)) { cfg.order = m.order.slice(0, 100).map(k => str(k, 120)); this.save(); this.push(); } break;
      // Appareils (interface locale du PC seulement)
      case 'pair.renew': if (c.local) { this.code = this.newCode(); this.sendPairInfo(); } break;
      case 'pair.info': if (c.local) this.pairInfo().then(info => c.send(info)); break;
      case 'device.revoke': {
        if (!c.local) break;
        cfg.devices = cfg.devices.filter(d => d.id !== m.id);
        this.save();
        for (const x of this.clients) if (x.device === m.id) x.ws.close(4003, 'revoked');
        this.sendPairInfo();
        break;
      }
      case 'device.rename': {
        if (!c.local) break;
        const d = cfg.devices.find(x => x.id === m.id);
        if (d) { d.name = str(m.name, 40) || d.name; this.save(); this.sendPairInfo(); }
        break;
      }
      case 'forget': {
        if (c.local || !c.device) break;
        cfg.devices = cfg.devices.filter(d => d.id !== c.device);
        this.save(); this.sendPairInfo();
        c.ws.close(4003, 'revoked');
        break;
      }
    }
  }

  /* ───────── HTTP : télécommande web, découverte, envoi de sons ───────── */

  http(req, res) {
    const u = new URL(req.url, 'http://x');
    const headers = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
    if (u.pathname === '/api/hello') {
      res.writeHead(200, Object.assign(headers, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' }));
      res.end(JSON.stringify({ app: 'onda', name: this.name, version: this.version, id: this.cfg.id, port: this.port }));
      return;
    }
    if (u.pathname === '/api/sounds') { this.upload(req, res, u, headers); return; }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, headers); res.end(); return; }
    let rel = decodeURIComponent(u.pathname).replace(/^\/+/, '') || 'index.html';
    const file = path.normalize(path.join(this.appDir, rel));
    if (!file.startsWith(this.appDir + path.sep)) { res.writeHead(403, headers); res.end(); return; }
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) { res.writeHead(404, headers); res.end('Introuvable'); return; }
      res.writeHead(200, Object.assign(headers, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache', 'Content-Length': st.size }));
      if (req.method === 'HEAD') { res.end(); return; }
      fs.createReadStream(file).pipe(res);
    });
  }

  upload(req, res, u, headers) {
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, X-Onda-Token', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Max-Age': '600' };
    const reply = (code, body) => { res.writeHead(code, Object.assign({}, headers, cors, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })); res.end(JSON.stringify(body)); };
    if (req.method === 'OPTIONS') { res.writeHead(204, Object.assign({}, headers, cors)); res.end(); return; }
    if (req.method !== 'POST') { reply(405, { ok: false }); return; }
    if (!this.checkToken(req.headers['x-onda-token'], req.socket.remoteAddress)) { reply(401, { ok: false, error: 'Non autorisé' }); req.resume(); return; }
    const name = str(u.searchParams.get('name'), 80);
    const type = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    let ext = SOUND_TYPES[type];
    const fromName = (/\.([a-z0-9]{2,4})$/i.exec(name) || [])[1];
    if (!ext && fromName && SOUND_EXT.includes(fromName.toLowerCase())) ext = fromName.toLowerCase();
    if (!ext) { reply(415, { ok: false, error: 'Format non pris en charge (MP3, WAV, OGG, M4A, FLAC)' }); req.resume(); return; }
    if (Number(req.headers['content-length']) > MAX_SOUND) { reply(413, { ok: false, error: 'Fichier trop lourd (15 Mo max)' }); req.resume(); return; }
    const chunks = [];
    let size = 0, over = false;
    req.on('data', c => { if (over) return; size += c.length; if (size > MAX_SOUND) { over = true; reply(413, { ok: false, error: 'Fichier trop lourd (15 Mo max)' }); req.destroy(); return; } chunks.push(c); });
    req.on('end', () => {
      if (over) return;
      if (!size) { reply(400, { ok: false, error: 'Fichier vide' }); return; }
      try {
        const s = this.saveSoundFile(Buffer.concat(chunks), ext, name.replace(/\.[a-z0-9]{2,4}$/i, ''));
        reply(200, { ok: true, id: s.id });
      } catch (e) { reply(500, { ok: false, error: e.message }); }
    });
  }
}

module.exports = { Agent, DEFAULT_PORT };
