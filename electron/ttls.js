'use strict';
// Liaison directe avec TikTok LIVE Studio par son serveur local « Stream Deck »
// (socket.io sur 127.0.0.1, salle « stream_deck », protocole streamdeck_ttls_v1).
// Contrairement aux raccourcis clavier, ça marche quelle que soit la fenêtre au premier plan,
// même quand LIVE Studio tourne en administrateur.
const EventEmitter = require('events');
const WebSocket = require('ws');

const PORTS = [28189, 39728, 34246, 42205, 38534, 40825, 40622];
const NS = 'stream_deck';
const PROTOCOL = 'streamdeck_ttls_v1';
const A = n => 'com.tiktok.livestudio.' + n;

class LiveStudioLink extends EventEmitter {
  constructor(opts) {
    super();
    this.opts = opts || {};
    this.ws = null;
    this.port = 0;
    this.ready = false;
    this.settings = null;
    this.ackId = 1;
    this.pending = new Map();
    this.portIdx = 0;
    this.stopped = true;
  }

  start() {
    if (!this.stopped) return;
    this.stopped = false;
    this.connect();
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.retry);
    if (this.ws) try { this.ws.terminate(); } catch { /* déjà fermé */ }
    this.ws = null;
    this.setReady(false);
  }

  setReady(v) {
    if (this.ready === v) return;
    this.ready = v;
    if (!v) { this.settings = null; this.pending.forEach(p => p({ code: -2 })); this.pending.clear(); }
    this.emit('change');
  }

  connect() {
    if (this.stopped) return;
    const port = (this.opts.ports || PORTS)[this.portIdx];
    let ws;
    try { ws = new WebSocket(`ws://127.0.0.1:${port}/socket.io/?EIO=4&transport=websocket`, PROTOCOL, { handshakeTimeout: 2000 }); } catch { this.next(true); return; }
    this.ws = ws;
    let opened = false;
    ws.on('message', d => { opened = true; this.onMessage(String(d), port); });
    ws.on('error', () => { /* la fermeture suit */ });
    ws.on('close', () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.setReady(false);
      this.next(!opened);
    });
  }

  // Essaie le port suivant si celui-ci ne répond pas ; sinon revient au même plus tard
  next(failed) {
    if (this.stopped) return;
    const ports = this.opts.ports || PORTS;
    if (failed) this.portIdx = (this.portIdx + 1) % ports.length;
    const wait = failed && this.portIdx !== 0 ? 150 : (this.opts.retryMs || 4000);
    clearTimeout(this.retry);
    this.retry = setTimeout(() => this.connect(), wait);
  }

  send(raw) { if (this.ws && this.ws.readyState === 1) this.ws.send(raw); }

  emitEv(name, arg, cb) {
    const args = [NS + '/' + name].concat(arg === undefined ? [] : [arg]);
    if (cb) { const id = this.ackId++; this.pending.set('a' + id, cb); this.send('42' + id + JSON.stringify(args)); } else this.send('42' + JSON.stringify(args));
  }

  onMessage(d, port) {
    if (d === '2') { this.send('3'); return; }
    if (d[0] === '0') { this.send('40'); return; }
    if (d.startsWith('40')) {
      this.port = port;
      this.emitEv('join_room', undefined, () => { this.setReady(true); });
      return;
    }
    if (d.startsWith('44')) { try { this.ws.close(); } catch { /* rien */ } return; }
    const ack = /^43(\d+)/.exec(d);
    if (ack) { const k = 'a' + ack[1]; const cb = this.pending.get(k); if (cb) { this.pending.delete(k); cb(); } return; }
    if (!d.startsWith('42')) return;
    let msg;
    try { msg = JSON.parse(d.slice(d.indexOf('['))); } catch { return; }
    const [ch, payload] = msg;
    if (typeof ch !== 'string' || !ch.startsWith(NS + '/')) return;
    const name = ch.slice(NS.length + 1);
    if (name === 'sync_settings') {
      try { this.settings = Object.assign({}, this.settings, JSON.parse(payload)); } catch { return; }
      if (!this.ready) this.setReady(true); else this.emit('change');
      return;
    }
    const cb = this.pending.get(name);
    if (cb) { this.pending.delete(name); let r = {}; try { r = JSON.parse(payload); } catch { /* réponse vide */ } cb(r || {}); }
  }

  // Appelle une action Stream Deck de LIVE Studio ; résout { code } (0 = fait, -1 = refusé, -2 = pas de liaison)
  call(action, payload) {
    return new Promise(res => {
      if (!this.ready) { res({ code: -2 }); return; }
      const context = 'onda' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
      const t = setTimeout(() => { if (this.pending.delete(context)) res({ code: -3 }); }, this.opts.timeoutMs || 4000);
      this.pending.set(context, r => { clearTimeout(t); res({ code: typeof r.code === 'number' ? r.code : 0 }); });
      this.emitEv('action_emit', JSON.stringify({ action: A(action), payload: payload || {}, context }));
    });
  }

  get live() { return this.settings ? Number(this.settings.stream_status) || 0 : 0; }
  get scene() { return this.settings ? this.settings.scene || '' : ''; }
  get sceneNames() { return this.settings && Array.isArray(this.settings.scene_list) ? this.settings.scene_list.map(s => s.name) : []; }

  // Sources caméra de la scène affichée (pour couper / remettre la caméra)
  cameraSources() {
    const st = this.settings || {};
    const sc = (st.scene_list || []).find(s => s.name === st.scene);
    if (!sc) return { scene: null, list: [] };
    const camIds = new Set(((st.camera_effect || {}).sourceList || []).map(x => x.value).filter(v => v !== 'all' && v !== 'default'));
    const list = (sc.sources || []).filter(x => camIds.has(x.value) || /cam[ée]ra|webcam|camera/i.test(x.label || ''));
    const visible = new Set((sc.visible_sources || []).map(x => x.value));
    return { scene: sc.name, list: list.map(x => ({ id: x.value, visible: visible.has(x.value) })) };
  }

  /**
   * Exécute une fonction Onda. Renvoie { done, text?, kind? } ; done=false sans texte = passer au clavier.
   */
  async run(a, s) {
    if (!this.ready) return { done: false };
    const st = this.settings || {};
    const ok = r => r.code === 0;
    switch (a) {
      case 'start':
        if (this.live === 2) return { done: true, text: 'Le LIVE est déjà en cours', kind: 'info' };
        if (this.live === 1) { const r = await this.call('livepauseresume'); return ok(r) ? { done: true } : { done: true, text: 'LIVE Studio n’a pas repris le LIVE', kind: 'error' }; }
        return (ok(await this.call('livestartend'))) ? { done: true } : { done: true, text: 'LIVE Studio n’a pas démarré le LIVE (configure-le d’abord dans LIVE Studio)', kind: 'error' };
      case 'stop':
        if (this.live === 0) return { done: true, text: 'Aucun LIVE en cours', kind: 'info' };
        return ok(await this.call('livestartend')) ? { done: true } : { done: true, text: 'LIVE Studio n’a pas arrêté le LIVE', kind: 'error' };
      case 'pause':
        if (this.live === 0) return { done: true, text: 'Aucun LIVE en cours', kind: 'info' };
        return ok(await this.call('livepauseresume')) ? { done: true } : { done: true, text: 'LIVE Studio a refusé la pause', kind: 'error' };
      case 'scene': {
        const names = this.sceneNames;
        const want = String(s.scene || '').replace(/ \(horizontal\)$/, '');
        const name = names.includes(s.scene) ? s.scene : names.includes(want) ? want : null;
        if (!name) return { done: false };
        if (name === this.scene) return { done: true };
        return ok(await this.call('scene', { settings: { scene: name } })) ? { done: true } : { done: false };
      }
      case 'camera': {
        const { scene, list } = this.cameraSources();
        if (!list.length) return { done: false };
        // Tout cacher si une caméra est visible, sinon tout remontrer
        const anyOn = list.some(x => x.visible);
        let any = false;
        for (const x of list.filter(c => c.visible === anyOn)) if (ok(await this.call('source', { settings: { scene, source: x.id } }))) any = true;
        return any ? { done: true, text: anyOn ? 'Caméra coupée' : 'Caméra remise', kind: 'info' } : { done: false };
      }
      case 'pollQuick': case 'pollGift': case 'pollText': {
        const types = st.voteTypes || [];
        const t = types[{ pollQuick: 0, pollGift: 1, pollText: 2 }[a]];
        if (!t) return { done: false };
        return ok(await this.call('vote', { settings: { voteType: t } })) ? { done: true } : { done: false };
      }
      case 'highlight':
        if (st.highlight_able === false) return { done: true, text: 'Temps fort indisponible (seulement pendant un LIVE)', kind: 'info' };
        return ok(await this.call('highlight')) ? { done: true } : { done: false };
      case 'gallery':
        if (st.live_replay_able === false) return { done: true, text: 'Galerie indisponible (active la rediffusion instantanée dans LIVE Studio)', kind: 'info' };
        return ok(await this.call('recordinggallery')) ? { done: true } : { done: false };
      default: {
        const simple = { wave: 'sayhi', mic: 'mic', speaker: 'audio', record: 'recording', treasure: 'treasurebox', guess: 'guessgame', wishes: 'viewerwishes', goal: 'livegoal', cohost: 'cohost', multiguest: 'multiguest', goodybag: 'goodybag' }[a];
        if (!simple) return { done: false };
        return ok(await this.call(simple)) ? { done: true } : { done: false };
      }
    }
  }
}

// Fonctions disponibles par la liaison directe (sans raccourci clavier)
const DIRECT = new Set(['start', 'stop', 'pause', 'scene', 'camera', 'pollQuick', 'pollGift', 'pollText', 'highlight', 'gallery', 'wave', 'mic', 'speaker', 'record', 'treasure', 'guess', 'wishes', 'goal', 'cohost', 'multiguest', 'goodybag']);
// Fonctions qui n'existent que par la liaison directe
const DIRECT_ONLY = new Set(['pause', 'pollGift', 'goal', 'cohost', 'multiguest', 'goodybag']);

module.exports = { LiveStudioLink, DIRECT, DIRECT_ONLY };
