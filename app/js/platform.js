/* Onda — couche plateforme : Windows (Electron), Android (Capacitor) ou navigateur. */
(function () {
  'use strict';
  const REPO = 'PrimeSyntaxTiktok/Onda';
  const cap = window.Capacitor;
  const isAndroid = !!(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform());
  const desktop = window.ondaDesktop || null;
  const kind = desktop ? 'windows' : isAndroid ? 'android' : 'web';
  const listeners = new Set();
  let state = { status: 'idle' };
  let plugin = null;

  function native() {
    if (plugin || !isAndroid) return plugin;
    plugin = typeof cap.registerPlugin === 'function' ? cap.registerPlugin('OndaNative') : (cap.Plugins && cap.Plugins.OndaNative);
    return plugin;
  }
  function emit(patch) {
    state = Object.assign({}, state, patch);
    listeners.forEach(fn => { try { fn(state); } catch (e) { console.error(e); } });
  }
  function cmp(a, b) {
    const pa = String(a || '0').replace(/^v/, '').split(/[.-]/).map(n => parseInt(n, 10) || 0);
    const pb = String(b || '0').replace(/^v/, '').split(/[.-]/).map(n => parseInt(n, 10) || 0);
    for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
    return 0;
  }
  async function latestRelease() {
    const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' });
    if (!r.ok) throw new Error('GitHub ' + r.status);
    return r.json();
  }
  function asset(rel, re) { const a = (rel.assets || []).find(x => re.test(x.name)); return a ? a.browser_download_url : null; }

  /* ───────── Mises à jour ───────── */
  async function check(manual) {
    if (kind === 'web') return;
    emit({ status: 'checking', manual: !!manual });
    if (kind === 'windows') { try { await desktop.update('check'); } catch (e) { emit({ status: 'error', message: String(e.message || e) }); } return; }
    try {
      const rel = await latestRelease();
      const url = asset(rel, /\.apk$/i);
      if (url && cmp(rel.tag_name, window.ONDA_VERSION) > 0) emit({ status: 'available', version: rel.tag_name.replace(/^v/, ''), url, manual: !!manual });
      else emit({ status: 'uptodate', manual: !!manual });
    } catch (e) { emit({ status: 'error', message: 'GitHub injoignable', manual: !!manual }); }
  }
  async function install() {
    if (kind === 'windows') { desktop.update('install'); return; }
    const p = native();
    if (kind !== 'android' || !p || !state.url) return;
    try {
      const perm = await p.canInstall();
      if (!perm.allowed) { emit({ status: 'permission' }); await p.openInstallSettings(); return; }
      emit({ status: 'downloading', percent: 0 });
      const sub = await p.addListener('progress', ev => emit({ status: 'downloading', percent: Math.round(ev.percent || 0) }));
      await p.downloadAndInstall({ url: state.url });
      if (sub && sub.remove) sub.remove();
      emit({ status: 'installing' });
    } catch (e) { emit({ status: 'error', message: 'Téléchargement impossible' }); }
  }
  if (desktop) desktop.onUpdate(s => emit(s));

  /* ───────── Appareil ───────── */
  let devName = null;
  async function deviceName() {
    if (devName) return devName;
    if (kind === 'android') {
      try { const i = await native().getInfo(); devName = [i.manufacturer, i.model].filter(Boolean).join(' ').replace(/^(\w+) \1/i, '$1'); } catch (e) { /* inconnu */ }
      devName = devName || 'Téléphone Android';
      return devName;
    }
    const ua = navigator.userAgent;
    const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'Appareil';
    const br = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Navigateur';
    devName = `${br} · ${os}`;
    return devName;
  }
  async function localIps() {
    if (kind !== 'android') return [];
    try { const r = await native().netInfo(); return (r.ips || []).filter(ip => /^\d+\.\d+\.\d+\.\d+$/.test(ip)); } catch (e) { return []; }
  }
  function keepAwake(on) {
    if (kind === 'android') { const p = native(); if (p && p.keepAwake) p.keepAwake({ on: !!on }).catch(() => {}); return; }
    if (kind === 'web' && 'wakeLock' in navigator) {
      if (on) { navigator.wakeLock.request('screen').then(l => { keepAwake.lock = l; }).catch(() => {}); }
      else if (keepAwake.lock) { keepAwake.lock.release().catch(() => {}); keepAwake.lock = null; }
    }
  }
  function openExternal(url) {
    if (!/^https?:\/\//i.test(url)) return;
    if (desktop) { desktop.openExternal(url); return; }
    const p = native();
    if (p && p.openUrl && /^https:/i.test(url)) { p.openUrl({ url }).catch(() => window.open(url, '_blank', 'noopener')); return; }
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  window.Platform = {
    kind, repo: REPO, desktop, native,
    version: window.ONDA_VERSION,
    hosted: kind === 'web' && location.protocol === 'https:',
    get state() { return state; },
    onUpdate(fn) { listeners.add(fn); fn(state); return () => listeners.delete(fn); },
    check, install, latestRelease, asset, cmp,
    deviceName, localIps, keepAwake, openExternal,
  };
})();
