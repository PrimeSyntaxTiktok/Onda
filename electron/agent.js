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

const DEFAULT_PORT = 47800;
const MUSIC_APPS = ['spotify.exe', 'deezer.exe', 'applemusic.exe', 'tidal.exe', 'itunes.exe', 'amazon music.exe', 'vlc.exe', 'foobar2000.exe', 'musicbee.exe', 'aimp.exe', 'youtube music.exe', 'youtube music desktop app.exe', 'qobuz.exe', 'winamp.exe'];
const DEFAULT_SCENES = [
  { id: 'start', name: 'Début de live', icon: 'live', fade: 800, items: { in: { mute: false }, music: { v: 0.3 } } },
  { id: 'talk', name: 'Discussion', icon: 'talk', fade: 800, items: { in: { mute: false }, music: { v: 0.12 } } },
  { id: 'pause', name: 'Pause', icon: 'pause', fade: 1200, items: { in: { mute: true }, music: { v: 0.7 } } },
  { id: 'end', name: 'Fin du live', icon: 'end', fade: 1500, items: { in: { mute: true }, music: { v: 0.5 } } },
];
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};

const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');
const uid = (n = 9) => crypto.randomBytes(n).toString('base64url');
const isLoopback = a => /^(::1|127\.|::ffff:127\.)/.test(a || '');
const clamp01 = v => Math.max(0, Math.min(1, Number(v) || 0));
const str = (v, max = 60) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, '').trim().slice(0, max);

class Agent extends EventEmitter {
  constructor(opts) {
    super();
    this.appDir = opts.appDir;
    this.dataDir = opts.dataDir;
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
    this.load();
    this.port = Number(opts.port) || this.cfg.port || DEFAULT_PORT;
  }

  /* ───────── Configuration ───────── */

  load() {
    let c = {};
    try { c = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch (e) { /* première ouverture */ }
    this.cfg = {
      id: c.id || uid(8),
      port: c.port || DEFAULT_PORT,
      devices: Array.isArray(c.devices) ? c.devices : [],
      scenes: Array.isArray(c.scenes) ? c.scenes : DEFAULT_SCENES,
      shortcuts: Array.isArray(c.shortcuts) ? c.shortcuts : [],
      music: Array.isArray(c.music) ? c.music : MUSIC_APPS.slice(),
      hidden: Array.isArray(c.hidden) ? c.hidden : [],
      order: Array.isArray(c.order) ? c.order : [],
    };
    this.code = this.newCode();
    this.save();
  }

  save() {
    try {
      fs.mkdirSync(this.dataDir, { recursive: true });
      const tmp = this.file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(this.cfg, null, 2));
      fs.renameSync(tmp, this.file);
    } catch (e) { this.emit('log', 'sauvegarde impossible : ' + e.message); }
  }

  newCode() { return String(crypto.randomInt(0, 1000000)).padStart(6, '0'); }

  /* ───────── Démarrage ───────── */

  start() {
    if (!this.engineLaunched) { this.engineLaunched = true; this.startEngine(); }
    this.server = http.createServer((req, res) => this.http(req, res));
    this.wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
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
        this.push();
        this.emit('audio', m);
        break;
      case 'media':
        this.media = { current: m.current, sessions: m.sessions || [] };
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
        this.broadcast({ t: 'cover', id: m.id, data: m.data });
        break;
      case 'lv':
        for (const c of this.clients) if (c.auth && c.meters) c.sendRaw(m.raw || (m.raw = JSON.stringify(m)));
        break;
      case 'keys':
        if (m.id) this.broadcast({ t: 'toast', kind: m.ok ? 'ok' : 'error', text: m.ok ? 'Raccourci envoyé' : 'Raccourci invalide' });
        break;
      case 'log':
        this.emit('log', 'moteur : ' + m.m);
        break;
    }
  }

  updateMeters() {
    const on = [...this.clients].some(c => c.auth && c.meters);
    if (on !== this.metersOn || !this.metersSent) { this.metersOn = on; this.metersSent = true; this.send({ c: 'meters', on }); }
  }

  /* ───────── État partagé avec les télécommandes ───────── */

  snapshot() {
    return {
      t: 'state',
      name: this.name,
      version: this.version,
      engine: this.engineReady ? 'ok' : (this.engineError || 'starting'),
      audio: this.audio,
      media: this.media,
      scenes: this.cfg.scenes,
      shortcuts: this.cfg.shortcuts.map(s => ({ id: s.id, name: s.name, combo: s.combo })),
      music: this.cfg.music,
      hidden: this.cfg.hidden,
      order: this.cfg.order,
    };
  }

  push() {
    if (this.pushTimer) return;
    this.pushTimer = setTimeout(() => {
      this.pushTimer = null;
      const raw = JSON.stringify(this.snapshot());
      for (const c of this.clients) if (c.auth) c.sendRaw(raw);
    }, 40);
  }

  broadcast(msg) {
    const raw = JSON.stringify(msg);
    for (const c of this.clients) if (c.auth) c.sendRaw(raw);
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

  /* ───────── Connexions WebSocket ───────── */

  connect(ws, req) {
    const c = {
      ws, ip: req.socket.remoteAddress || '', auth: false, local: false, meters: false, device: null,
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
      try { c.auth ? this.command(c, m) : this.login(c, m); } catch (e) { this.emit('log', 'commande : ' + e.message); }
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
      const tok = String(m.token || '');
      if (tok && tok === this.localToken && isLoopback(c.ip)) { c.local = true; return this.authed(c); }
      const h = sha(tok);
      const dev = this.cfg.devices.find(d => d.hash === h);
      if (!dev) { c.send({ t: 'auth', ok: false, error: 'unknown' }); return; }
      dev.seen = Date.now(); this.save();
      c.device = dev.id;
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
    if (c.local) this.pairInfo().then(info => c.send(info));
    this.emitClients();
  }

  emitClients() {
    const remote = [...this.clients].filter(c => c.auth && !c.local).length;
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

  sceneItems(items) {
    const out = [];
    const add = (target, it) => {
      if (!it || typeof it !== 'object') return;
      const o = { target };
      if (it.v != null) o.v = clamp01(it.v);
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
    const a = this.audio || {};
    const items = {};
    if (parts.out && a.out) items.out = { v: a.out.vol, mute: a.out.mute };
    if (parts.in && a.in) items.in = { v: a.in.vol, mute: a.in.mute };
    if (parts.apps) {
      items.apps = {};
      for (const app of a.apps || []) if (!app.sys) items.apps[app.key] = { v: app.vol, mute: app.mute };
    }
    return items;
  }

  command(c, m) {
    switch (m.t) {
      case 'vol': { const t = this.target(m.target); if (t) this.send({ c: 'vol', target: t, v: clamp01(m.v), ms: Math.min(5000, Math.max(0, Number(m.ms) || 0)) }); break; }
      case 'mute': { const t = this.target(m.target); if (t) this.send({ c: 'mute', target: t, v: typeof m.v === 'boolean' ? m.v : null }); break; }
      case 'default': if (typeof m.id === 'string' && m.id.length < 200) this.send({ c: 'default', id: m.id }); break;
      case 'media': if (['toggle', 'play', 'pause', 'next', 'prev', 'stop'].includes(m.a)) this.send({ c: 'media', a: m.a, app: typeof m.app === 'string' ? m.app.slice(0, 200) : null }); break;
      case 'meters': c.meters = !!m.on; this.updateMeters(); break;
      case 'scene.apply': {
        const s = this.cfg.scenes.find(x => x.id === m.id);
        if (!s) break;
        this.send({ c: 'scene', ms: Math.min(10000, Math.max(0, Number(s.fade) || 0)), items: this.sceneItems(s.items || {}) });
        this.broadcast({ t: 'scene', id: s.id });
        break;
      }
      case 'scene.save': {
        const s = m.scene || {};
        let sc = this.cfg.scenes.find(x => x.id === s.id);
        if (!sc) { if (this.cfg.scenes.length >= 24) break; sc = { id: uid(5), icon: 'star', fade: 800, items: {} }; this.cfg.scenes.push(sc); }
        if (s.name != null) sc.name = str(s.name, 32) || 'Scène';
        if (s.icon != null) sc.icon = str(s.icon, 16);
        if (s.fade != null) sc.fade = Math.min(10000, Math.max(0, Number(s.fade) || 0));
        if (s.capture) sc.items = this.capture(s.capture);
        else if (s.items && typeof s.items === 'object') sc.items = JSON.parse(JSON.stringify(s.items));
        if (!sc.name) sc.name = 'Scène';
        this.save(); this.push();
        break;
      }
      case 'scene.delete': this.cfg.scenes = this.cfg.scenes.filter(x => x.id !== m.id); this.save(); this.push(); break;
      case 'scene.reset': this.cfg.scenes = JSON.parse(JSON.stringify(DEFAULT_SCENES)); this.save(); this.push(); break;
      case 'shortcut.save': {
        const name = str(m.name, 32), combo = str(m.combo, 60).toLowerCase();
        if (!name || !/^[a-z0-9+*./\- ]+$/.test(combo)) break;
        let s = this.cfg.shortcuts.find(x => x.id === m.id);
        if (!s) { if (this.cfg.shortcuts.length >= 30) break; s = { id: uid(5) }; this.cfg.shortcuts.push(s); }
        s.name = name; s.combo = combo;
        this.save(); this.push();
        break;
      }
      case 'shortcut.delete': this.cfg.shortcuts = this.cfg.shortcuts.filter(x => x.id !== m.id); this.save(); this.push(); break;
      case 'shortcut.run': { const s = this.cfg.shortcuts.find(x => x.id === m.id); if (s) this.send({ c: 'keys', combo: s.combo, id: s.id }); break; }
      case 'music.toggle': {
        const k = str(m.key, 120).toLowerCase();
        if (!k) break;
        this.cfg.music = this.cfg.music.includes(k) ? this.cfg.music.filter(x => x !== k) : this.cfg.music.concat(k);
        this.save(); this.push();
        break;
      }
      case 'app.hide': {
        const k = str(m.key, 120).toLowerCase();
        if (!k) break;
        this.cfg.hidden = m.hidden ? [...new Set(this.cfg.hidden.concat(k))] : this.cfg.hidden.filter(x => x !== k);
        this.save(); this.push();
        break;
      }
      case 'app.order': if (Array.isArray(m.order)) { this.cfg.order = m.order.slice(0, 100).map(k => str(k, 120)); this.save(); this.push(); } break;
      case 'pair.renew': if (c.local) { this.code = this.newCode(); this.sendPairInfo(); } break;
      case 'pair.info': if (c.local) this.pairInfo().then(info => c.send(info)); break;
      case 'device.revoke': {
        if (!c.local) break;
        this.cfg.devices = this.cfg.devices.filter(d => d.id !== m.id);
        this.save();
        for (const x of this.clients) if (x.device === m.id) x.ws.close(4003, 'revoked');
        this.sendPairInfo();
        break;
      }
      case 'forget': {
        if (c.local || !c.device) break;
        this.cfg.devices = this.cfg.devices.filter(d => d.id !== c.device);
        this.save(); this.sendPairInfo();
        c.ws.close(4003, 'revoked');
        break;
      }
    }
  }

  /* ───────── HTTP : télécommande web + découverte ───────── */

  http(req, res) {
    const u = new URL(req.url, 'http://x');
    const headers = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
    if (u.pathname === '/api/hello') {
      res.writeHead(200, Object.assign(headers, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' }));
      res.end(JSON.stringify({ app: 'onda', name: this.name, version: this.version, id: this.cfg.id, port: this.port }));
      return;
    }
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
}

module.exports = { Agent, DEFAULT_PORT };
