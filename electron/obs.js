/* Onda — client OBS WebSocket v5 (OBS Studio 28 et plus). */
'use strict';
const crypto = require('crypto');
const WebSocket = require('ws');
const { EventEmitter } = require('events');

const b64sha = s => crypto.createHash('sha256').update(s).digest('base64');
const OBS_ACTS = ['scene', 'stream', 'record', 'recPause', 'replay', 'mute', 'source', 'studio', 'vcam'];

class Obs extends EventEmitter {
  constructor() {
    super();
    this.ws = null;
    this.cfg = null;
    this.pending = new Map();
    this.retry = null;
    this.n = 0;
    this.state = { status: 'off', error: '', scene: '', scenes: [], streaming: false, recording: false, recPaused: false, replay: false, vcam: false, inputs: [], muted: [] };
  }

  configure(cfg) {
    this.cfg = Object.assign({}, cfg);
    this.stop();
    if (this.cfg.on) this.connect();
    else this.set({ status: 'off', error: '', streaming: false, recording: false });
  }

  set(o) { Object.assign(this.state, o); this.emit('change'); }

  connect() {
    clearTimeout(this.retry);
    const c = this.cfg;
    if (!c || !c.on) return;
    this.set({ status: 'connecting', error: '' });
    let ws;
    try { ws = new WebSocket(`ws://${c.host}:${c.port}`, { handshakeTimeout: 4000 }); } catch (e) { this.fail(e.message); return; }
    this.ws = ws;
    let err = '';
    ws.on('message', d => { let m; try { m = JSON.parse(d); } catch (e) { return; } this.onMsg(ws, m); });
    ws.on('error', e => { err = e.code === 'ECONNREFUSED' ? 'OBS introuvable : lance OBS et active le serveur WebSocket' : (e.message || 'Erreur OBS'); });
    ws.on('close', code => {
      if (this.ws !== ws) return;
      this.ws = null;
      for (const p of this.pending.values()) p.reject(new Error('OBS déconnecté'));
      this.pending.clear();
      this.fail(code === 4009 ? 'Mot de passe OBS incorrect' : this.state.status === 'ok' ? 'OBS a été fermé' : (err || 'Connexion à OBS impossible'));
    });
  }

  fail(msg) {
    this.set({ status: 'error', error: msg, streaming: false, recording: false, recPaused: false });
    if (this.cfg && this.cfg.on) this.retry = setTimeout(() => this.connect(), 8000);
  }

  stop() {
    clearTimeout(this.retry);
    const ws = this.ws;
    this.ws = null;
    if (ws) { try { ws.terminate(); } catch (e) { /* déjà fermé */ } }
  }

  onMsg(ws, m) {
    if (m.op === 0) {
      const d = { rpcVersion: 1, eventSubscriptions: 1 | 4 | 8 | 64 };
      const a = m.d && m.d.authentication;
      if (a) d.authentication = b64sha(b64sha((this.cfg.pass || '') + a.salt) + a.challenge);
      ws.send(JSON.stringify({ op: 1, d }));
    } else if (m.op === 2) {
      this.set({ status: 'ok', error: '' });
      this.refresh();
    } else if (m.op === 7) {
      const p = this.pending.get(m.d.requestId);
      if (!p) return;
      this.pending.delete(m.d.requestId);
      if (m.d.requestStatus && m.d.requestStatus.result) p.resolve(m.d.responseData || {});
      else p.reject(new Error((m.d.requestStatus && m.d.requestStatus.comment) || 'OBS a refusé la commande'));
    } else if (m.op === 5) this.onEvent(m.d.eventType, m.d.eventData || {});
  }

  req(type, data) {
    return new Promise((resolve, reject) => {
      if (!this.ws || this.state.status !== 'ok') { reject(new Error('OBS n’est pas connecté')); return; }
      const id = String(++this.n);
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ op: 6, d: { requestType: type, requestId: id, requestData: data || {} } }));
      setTimeout(() => { if (this.pending.delete(id)) reject(new Error('OBS ne répond pas')); }, 5000);
    });
  }

  async refresh() {
    try {
      const [sl, st, rc, inp] = await Promise.all([this.req('GetSceneList'), this.req('GetStreamStatus'), this.req('GetRecordStatus'), this.req('GetInputList')]);
      const opt = async (t, k) => { try { return !!(await this.req(t))[k]; } catch (e) { return false; } };
      const inputs = (inp.inputs || []).map(i => i.inputName).slice(0, 60);
      const muted = [];
      await Promise.all(inputs.map(async n => { try { if ((await this.req('GetInputMute', { inputName: n })).inputMuted) muted.push(n); } catch (e) { /* pas audio */ } }));
      this.set({
        scene: sl.currentProgramSceneName || '',
        scenes: (sl.scenes || []).map(s => s.sceneName).reverse(),
        streaming: !!st.outputActive, recording: !!rc.outputActive, recPaused: !!rc.outputPaused,
        replay: await opt('GetReplayBufferStatus', 'outputActive'), vcam: await opt('GetVirtualCamStatus', 'outputActive'),
        inputs, muted,
      });
    } catch (e) { /* OBS occupé : on réessaiera au prochain évènement */ }
  }

  onEvent(t, d) {
    switch (t) {
      case 'CurrentProgramSceneChanged': this.set({ scene: d.sceneName }); this.emit('scene', d.sceneName); break;
      case 'SceneListChanged': case 'SceneCreated': case 'SceneRemoved': case 'SceneNameChanged':
      case 'InputCreated': case 'InputRemoved': case 'InputNameChanged': this.refresh(); break;
      case 'InputMuteStateChanged': {
        const muted = this.state.muted.filter(n => n !== d.inputName);
        if (d.inputMuted) muted.push(d.inputName);
        this.set({ muted });
        break;
      }
      case 'StreamStateChanged':
        if (d.outputState === 'OBS_WEBSOCKET_OUTPUT_STARTED' || d.outputState === 'OBS_WEBSOCKET_OUTPUT_STOPPED') { this.set({ streaming: !!d.outputActive }); this.emit('stream', !!d.outputActive); }
        break;
      case 'RecordStateChanged': this.set({ recording: !!d.outputActive, recPaused: d.outputState === 'OBS_WEBSOCKET_OUTPUT_PAUSED' }); break;
      case 'ReplayBufferStateChanged': this.set({ replay: !!d.outputActive }); break;
      case 'VirtualcamStateChanged': this.set({ vcam: !!d.outputActive }); break;
    }
  }

  async action(s) {
    const v3 = (on, off, tog) => (s.v === 'on' ? on : s.v === 'off' ? off : tog);
    switch (s.a) {
      case 'scene': return this.req('SetCurrentProgramScene', { sceneName: s.name });
      case 'stream': return this.req(v3('StartStream', 'StopStream', 'ToggleStream'));
      case 'record': return this.req(v3('StartRecord', 'StopRecord', 'ToggleRecord'));
      case 'recPause': return this.req(v3('PauseRecord', 'ResumeRecord', 'ToggleRecordPause'));
      case 'replay': return this.req('SaveReplayBuffer');
      case 'vcam': return this.req(v3('StartVirtualCam', 'StopVirtualCam', 'ToggleVirtualCam'));
      case 'studio': { const { studioModeEnabled } = await this.req('GetStudioModeEnabled'); return this.req('SetStudioModeEnabled', { studioModeEnabled: !studioModeEnabled }); }
      case 'mute':
        if (s.v === 'toggle' || !s.v) return this.req('ToggleInputMute', { inputName: s.name });
        return this.req('SetInputMute', { inputName: s.name, inputMuted: s.v === 'on' });
      case 'source': {
        const scene = s.scene || this.state.scene;
        const { sceneItemId } = await this.req('GetSceneItemId', { sceneName: scene, sourceName: s.name });
        const { sceneItemEnabled } = await this.req('GetSceneItemEnabled', { sceneName: scene, sceneItemId });
        return this.req('SetSceneItemEnabled', { sceneName: scene, sceneItemId, sceneItemEnabled: v3(true, false, !sceneItemEnabled) });
      }
    }
    return null;
  }
}

module.exports = { Obs, OBS_ACTS };
