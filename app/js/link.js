/* Onda — liaison avec l'agent du PC (WebSocket), appairage, PC mémorisés et recherche sur le réseau local. */
(function () {
  'use strict';
  const KEY = 'onda.hosts';
  const PORT = 47800;
  const handlers = {};
  let ws = null, target = null, status = 'idle', retry = 0, timer = null, openTimer = null, info = null;

  function on(ev, fn) { (handlers[ev] = handlers[ev] || []).push(fn); }
  function emit(ev, data) { (handlers[ev] || []).forEach(fn => { try { fn(data); } catch (e) { console.error(e); } }); }
  function setStatus(s, extra) { status = s; emit('status', Object.assign({ status: s, target, info }, extra || {})); }

  function hosts() { try { const h = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(h) ? h : []; } catch (e) { return []; } }
  function writeHosts(list) { localStorage.setItem(KEY, JSON.stringify(list.slice(0, 8))); }
  function remember(rec) {
    const list = hosts().filter(h => h.id !== rec.id && h.host !== rec.host);
    list.unshift(Object.assign({ last: Date.now() }, rec));
    writeHosts(list);
  }
  function forget(id) { writeHosts(hosts().filter(h => h.id !== id)); }
  function dropToken(host, id) { writeHosts(hosts().map(h => (h.host === host || (id && h.id === id)) ? Object.assign({}, h, { token: null }) : h)); }

  function normHost(h) {
    h = String(h || '').trim().replace(/^[a-z]+:\/\//i, '').replace(/\/.*$/, '');
    if (!h) return '';
    return /:\d+$/.test(h) ? h : h + ':' + PORT;
  }

  function close(silent) {
    clearTimeout(timer); clearTimeout(openTimer);
    if (ws) { const w = ws; ws = null; w.onclose = w.onmessage = w.onerror = w.onopen = null; try { w.close(); } catch (e) { /* déjà fermé */ } }
    if (!silent) setStatus('idle');
  }

  /** target : { host, token?, code?, local?, device? } */
  function connect(t) {
    close(true);
    target = Object.assign({}, t, { host: normHost(t.host) });
    if (!target.host) { setStatus('error', { error: 'Adresse invalide' }); return; }
    setStatus(target.code ? 'pairing' : 'connecting');
    let sock;
    try { sock = new WebSocket(`ws://${target.host}/ws`); } catch (e) { fail('Adresse invalide'); return; }
    ws = sock;
    openTimer = setTimeout(() => { if (ws === sock && sock.readyState !== 1) { try { sock.close(); } catch (e) { /* */ } } }, 5000);
    sock.onopen = () => { clearTimeout(openTimer); };
    sock.onmessage = ev => {
      let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
      handle(m, sock);
    };
    sock.onclose = ev => {
      if (ws !== sock) return;
      ws = null;
      clearTimeout(openTimer);
      if (ev.code === 4003) { dropToken(target.host, info && info.id); setStatus('needpair', { error: 'Cet appareil a été retiré du PC' }); return; }
      if (status === 'pairing' || status === 'needpair' || status === 'error') return;
      const wasOnline = status === 'online';
      retry = wasOnline ? 0 : retry + 1;
      setStatus('offline', { retry });
      emit('lost', { retry, wasOnline });
      timer = setTimeout(() => connect(target), Math.min(6000, 600 + retry * 900));
    };
  }

  function fail(error) { close(true); setStatus('error', { error }); }

  async function handle(m, sock) {
    switch (m.t) {
      case 'hello':
        info = { id: m.id, name: m.name, version: m.version };
        if (target.code) {
          const device = target.device || (window.Platform ? await Platform.deviceName() : 'Appareil');
          sock.send(JSON.stringify({ t: 'pair', code: target.code, device }));
        } else if (target.token) {
          sock.send(JSON.stringify({ t: 'auth', token: target.token }));
        } else {
          const saved = hosts().find(h => h.id === m.id && h.token);
          if (saved) { target.token = saved.token; sock.send(JSON.stringify({ t: 'auth', token: saved.token })); }
          else { close(true); setStatus('needpair', { name: m.name }); }
        }
        break;
      case 'paired':
        target.token = m.token; delete target.code;
        if (!target.local) remember({ id: info.id, name: info.name, host: target.host, token: m.token });
        break;
      case 'auth':
        if (m.ok) {
          retry = 0;
          if (!target.local && target.token) remember({ id: info.id, name: info.name, host: target.host, token: target.token });
          setStatus('online', { local: !!m.local });
          emit('online', { local: !!m.local, info });
        } else if (target.code) {
          close(true); setStatus('needpair', { error: m.error || 'Code incorrect', name: info && info.name });
        } else {
          dropToken(target.host, info && info.id);
          close(true); setStatus('needpair', { name: info && info.name });
        }
        break;
      default:
        emit('message', m);
    }
  }

  function send(msg) {
    if (ws && ws.readyState === 1 && status === 'online') { ws.send(JSON.stringify(msg)); return true; }
    return false;
  }

  /* ───────── Recherche des PC sur le Wi-Fi (Android) ───────── */
  async function probe(host, ms) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), ms || 1400);
    try {
      const r = await fetch(`http://${normHost(host)}/api/hello`, { signal: ctl.signal, cache: 'no-store' });
      const j = await r.json();
      return j && j.app === 'onda' ? Object.assign({ host: normHost(host) }, j) : null;
    } catch (e) { return null; } finally { clearTimeout(t); }
  }

  async function scan(onFound, onProgress) {
    const prefixes = new Set();
    const ips = window.Platform ? await Platform.localIps() : [];
    ips.forEach(ip => prefixes.add(ip.split('.').slice(0, 3).join('.')));
    hosts().forEach(h => { const ip = h.host.split(':')[0]; if (/^\d+\.\d+\.\d+\.\d+$/.test(ip)) prefixes.add(ip.split('.').slice(0, 3).join('.')); });
    if (!prefixes.size) ['192.168.1', '192.168.0', '192.168.2', '192.168.10', '10.0.0'].forEach(p => prefixes.add(p));
    const own = new Set(ips);
    const queue = [];
    prefixes.forEach(p => { for (let i = 1; i < 255; i++) if (!own.has(`${p}.${i}`)) queue.push(`${p}.${i}`); });
    const found = [];
    let done = 0;
    const total = queue.length;
    async function worker() {
      while (queue.length) {
        const ip = queue.shift();
        const r = await probe(ip, 1300);
        done++;
        if (onProgress) onProgress(done / total);
        if (r && !found.some(f => f.id === r.id)) { found.push(r); if (onFound) onFound(r); }
      }
    }
    await Promise.all(Array.from({ length: 48 }, worker));
    return found;
  }

  /** Retrouve un PC mémorisé dont l'adresse a changé. */
  async function relocate(rec) {
    const found = await scan();
    const hit = found.find(f => f.id === rec.id);
    if (hit) { remember(Object.assign({}, rec, { host: hit.host })); return hit.host; }
    return null;
  }

  window.Link = {
    PORT, on, connect, close, send, hosts, forget, remember, normHost, probe, scan, relocate,
    get status() { return status; },
    get target() { return target; },
    get info() { return info; },
  };
})();
