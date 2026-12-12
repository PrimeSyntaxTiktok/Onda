// Onda — processus principal Electron (Windows) : fenêtre, zone de notification, agent audio local et mises à jour.
const { app, BrowserWindow, ipcMain, protocol, net, shell, Menu, Tray, nativeImage, nativeTheme, globalShortcut, session, clipboard } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const https = require('https');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { pathToFileURL } = require('url');
const { Agent } = require('./agent');

const APP_DIR = path.join(__dirname, '..', 'app');
const REPO = 'PrimeSyntaxTiktok/Onda';
const VERSION = app.getVersion();
const HIDDEN = process.argv.includes('--hidden');
let win = null, tray = null, agent = null, player = null, quitting = false;

app.setAppUserModelId('com.primesyntax.onda');
if (process.env.ONDA_DATA) app.setPath('userData', process.env.ONDA_DATA);
nativeTheme.themeSource = 'dark';

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

if (!process.env.ONDA_DATA && !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => showWindow());
}

/* ───────── Réglages de l'application ───────── */
const SETTINGS = () => path.join(app.getPath('userData'), 'desktop.json');
function readSettings() { try { return Object.assign({ tray: true }, JSON.parse(fs.readFileSync(SETTINGS(), 'utf8'))); } catch (e) { return { tray: true }; } }
function writeSettings(s) { try { fs.writeFileSync(SETTINGS(), JSON.stringify(s, null, 2)); } catch (e) { /* lecture seule */ } }
function getSettings() {
  const s = readSettings();
  s.autostart = app.isPackaged ? app.getLoginItemSettings({ args: ['--hidden'] }).openAtLogin : !!s.autostart;
  return s;
}
function setSetting(key, value) {
  const s = readSettings();
  if (key === 'autostart') {
    if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: !!value, args: ['--hidden'] });
    s.autostart = !!value;
  }
  if (key === 'tray') s.tray = !!value;
  if (key === 'sink') { s.sink = String(value || '').slice(0, 200); if (player && !player.isDestroyed()) player.webContents.send('onda:play', { t: 'sink', id: s.sink }); }
  writeSettings(s);
  return getSettings();
}

/* ───────── Mises à jour (installateur Onda) ───────── */
let upd = { status: 'idle' };
function sendUpd(patch) {
  upd = Object.assign({}, upd, patch);
  if (win && !win.isDestroyed()) win.webContents.send('onda:update', upd);
}
function cmp(a, b) {
  const pa = String(a).replace(/^v/, '').split('.').map(n => parseInt(n, 10) || 0);
  const pb = String(b).replace(/^v/, '').split('.').map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
}
function getJson(url) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'User-Agent': 'Onda-Desktop', Accept: 'application/vnd.github+json' } }, res => {
      if (res.statusCode !== 200) { res.resume(); reject(new Error('HTTP ' + res.statusCode)); return; }
      let body = '';
      res.setEncoding('utf8');
      res.on('data', c => { body += c; });
      res.on('end', () => { try { resolve(JSON.parse(body)); } catch (e) { reject(e); } });
    }).on('error', reject);
  });
}
async function checkUpdate() {
  if (!app.isPackaged) { sendUpd({ status: 'uptodate' }); return; }
  if (upd.status === 'downloading' || upd.status === 'ready') { sendUpd({}); return; }
  sendUpd({ status: 'checking' });
  try {
    const rel = await getJson(`https://api.github.com/repos/${REPO}/releases/latest`);
    const asset = (rel.assets || []).find(a => /^Onda-Setup-.*\.exe$/i.test(a.name));
    if (!asset || cmp(rel.tag_name, VERSION) <= 0) { sendUpd({ status: 'uptodate' }); return; }
    await download(asset, rel.tag_name.replace(/^v/, ''));
  } catch (e) { sendUpd({ status: 'error', message: 'Mise à jour impossible' }); }
}
function download(asset, version) {
  return new Promise((resolve, reject) => {
    const dir = path.join(os.tmpdir(), 'Onda-update');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, asset.name);
    sendUpd({ status: 'downloading', version, percent: 0 });
    const get = (url, hops) => {
      https.get(url, { headers: { 'User-Agent': 'Onda-Desktop', Accept: 'application/octet-stream' } }, res => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && hops < 8) { res.resume(); get(res.headers.location, hops + 1); return; }
        if (res.statusCode !== 200) { res.resume(); reject(new Error('HTTP ' + res.statusCode)); return; }
        const total = Number(res.headers['content-length']) || asset.size || 0;
        let done = 0, last = -1;
        const hash = crypto.createHash('sha256');
        const out = fs.createWriteStream(file);
        res.on('data', c => {
          done += c.length; hash.update(c);
          const p = total ? Math.floor(done * 100 / total) : 0;
          if (p !== last) { last = p; sendUpd({ status: 'downloading', version, percent: p }); }
        });
        res.pipe(out);
        out.on('finish', () => {
          const digest = 'sha256:' + hash.digest('hex');
          if (asset.digest && asset.digest !== digest) { fs.rmSync(file, { force: true }); reject(new Error('Empreinte invalide')); return; }
          sendUpd({ status: 'ready', version, file });
          resolve();
        });
        out.on('error', reject);
      }).on('error', reject);
    };
    get(asset.browser_download_url, 0);
  });
}
function installUpdate() {
  if (upd.status !== 'ready' || !upd.file || !fs.existsSync(upd.file)) return;
  const child = spawn(upd.file, ['--update', '--pid', String(process.pid)], { detached: true, stdio: 'ignore' });
  child.unref();
  quitting = true;
  setTimeout(() => app.quit(), 200);
}

/* ───────── Agent audio ───────── */
function enginePath() {
  if (process.env.ONDA_ENGINE) return process.env.ONDA_ENGINE;
  return app.isPackaged
    ? path.join(process.resourcesPath, 'engine', 'OndaEngine.exe')
    : path.join(__dirname, '..', 'engine', 'bin', 'Release', 'net48', 'OndaEngine.exe');
}
let agentError = null;
function startAgent() {
  agent = new Agent({ appDir: APP_DIR, dataDir: app.getPath('userData'), enginePath: enginePath(), version: VERSION, port: process.env.ONDA_PORT, host: {
    openPath: p => shell.openPath(p),
    openUrl: u => shell.openExternal(u),
    clipboard: { read: () => clipboard.readText(), write: t => clipboard.writeText(t) },
  } });
  agent.on('log', m => { if (!app.isPackaged) console.log('[onda]', m); });
  agent.on('clients', () => updateTray());
  agent.on('changed', () => updateTray());
  agent.on('audio', () => updateTray());
  agent.on('hotkeys', list => registerHotkeys(list));
  const listen = tries => agent.start().then(() => { agentError = null; }).catch(e => {
    agentError = e.code === 'EADDRINUSE' ? `Le port ${agent.port} est déjà utilisé` : e.message;
    if (tries < 40) setTimeout(() => { try { agent.server.close(); } catch (er) { /* */ } listen(tries + 1); }, 3000);
  });
  listen(0);
}

/* ───────── Lecteur de sons et de voix (fenêtre invisible) ───────── */
function createPlayer() {
  player = new BrowserWindow({
    show: false, width: 200, height: 200, skipTaskbar: true,
    webPreferences: { preload: path.join(__dirname, 'player-preload.js'), contextIsolation: true, sandbox: true, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required', devTools: !app.isPackaged },
  });
  player.loadURL('app://onda/player.html');
  player.webContents.once('did-finish-load', () => {
    const sink = readSettings().sink;
    if (sink) player.webContents.send('onda:play', { t: 'sink', id: sink });
    player.webContents.send('onda:play', { t: 'master', vol: agent.cfg.soundVol });
    agent.setPlayer(msg => { if (player && !player.isDestroyed()) player.webContents.send('onda:play', msg); });
  });
  player.webContents.on('render-process-gone', () => { agent.setPlayer(null); setTimeout(() => { if (!quitting) createPlayer(); }, 1500); });
}

/* ───────── Raccourcis clavier globaux ───────── */
function registerHotkeys(list) {
  if (!app.isReady()) { app.whenReady().then(() => registerHotkeys(list)); return; }
  globalShortcut.unregisterAll();
  const failed = [];
  for (const h of list) {
    try { if (!globalShortcut.register(h.accel, () => agent.runAction(h.act))) failed.push(h.accel); } catch (e) { failed.push(h.accel); }
  }
  agent.hotkeyResult(failed);
}

/* ───────── Zone de notification ───────── */
let trayKey = '';
function updateTray() {
  if (!tray || !agent) return;
  const a = agent.audio, mic = a && a.in;
  const remotes = [...agent.clients].filter(c => c.auth && !c.local).length;
  const live = !!agent.cfg.live.start, panic = !!agent.panic;
  const key = [mic ? mic.mute : '-', remotes, live, panic].join('|');
  if (key === trayKey) return;
  trayKey = key;
  tray.setToolTip(`Onda — ${mic ? (mic.mute ? 'micro coupé' : 'micro ouvert') : 'aucun micro'}${remotes ? ` · ${remotes} télécommande${remotes > 1 ? 's' : ''}` : ''}`);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Ouvrir Onda', click: showWindow },
    { type: 'separator' },
    { label: mic && mic.mute ? 'Rouvrir le micro' : 'Couper le micro', enabled: !!mic, click: () => agent.send({ c: 'mute', target: 'in', v: !(mic && mic.mute) }) },
    { label: panic ? 'Rétablir le son' : 'Coupure d’urgence', click: () => agent.togglePanic() },
    { label: live ? 'Arrêter le chrono du live' : 'Démarrer le chrono du live', click: () => agent.runAction({ t: 'live' }) },
    { label: 'Arrêter tous les sons', click: () => agent.stopSounds() },
    { type: 'separator' },
    { label: 'Quitter Onda', click: () => { quitting = true; app.quit(); } },
  ]));
}
function createTray() {
  const icon = nativeImage.createFromPath(path.join(APP_DIR, 'img', 'favicon.png')).resize({ width: 16, height: 16 });
  tray = new Tray(icon);
  tray.on('click', showWindow);
  trayKey = '';
  updateTray();
}

/* ───────── Fenêtre ───────── */
function showWindow() {
  if (!win || win.isDestroyed()) { createWindow(false); return; }
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
}
function createWindow(hidden) {
  win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 380, minHeight: 560,
    backgroundColor: '#07070c',
    title: 'Onda',
    icon: path.join(__dirname, '..', 'build', 'icon.ico'),
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#00000000', symbolColor: '#9a9ab0', height: 40 },
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: false,
      devTools: !app.isPackaged || !!process.env.ONDA_DEVTOOLS,
    },
  });
  Menu.setApplicationMenu(null);
  win.once('ready-to-show', () => { if (!hidden) win.show(); });
  win.on('close', e => {
    if (quitting || !readSettings().tray || process.env.ONDA_SNAPSHOT) return;
    e.preventDefault();
    win.hide();
  });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/i.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://')) { e.preventDefault(); if (/^https?:/i.test(url)) shell.openExternal(url); } });
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11') { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); }
    if (input.control && input.shift && input.key.toLowerCase() === 'i' && (!app.isPackaged || process.env.ONDA_DEVTOOLS)) { win.webContents.toggleDevTools(); e.preventDefault(); }
  });
  win.loadURL('app://onda/index.html' + (process.env.ONDA_QUERY || ''));

  if (process.env.ONDA_SNAPSHOT) {
    win.webContents.once('did-finish-load', () => setTimeout(async () => {
      const img = await win.webContents.capturePage();
      fs.writeFileSync(process.env.ONDA_SNAPSHOT, img.toPNG());
      quitting = true;
      app.quit();
    }, Number(process.env.ONDA_SNAPSHOT_DELAY) || 4000));
  }
}

app.whenReady().then(() => {
  protocol.handle('app', req => {
    const { pathname } = new URL(req.url);
    const rel = decodeURIComponent(pathname).replace(/^\/+/, '') || 'index.html';
    if (rel.startsWith('__sounds/')) {
      const dir = path.join(app.getPath('userData'), 'sounds');
      const f = path.normalize(path.join(dir, path.basename(rel)));
      if (!f.startsWith(dir + path.sep) || !fs.existsSync(f)) return new Response('Introuvable', { status: 404 });
      return net.fetch(pathToFileURL(f).toString());
    }
    const file = path.normalize(path.join(APP_DIR, rel));
    if (!file.startsWith(APP_DIR)) return new Response('Interdit', { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
  });

  startAgent();
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(perm === 'media' || perm === 'speaker-selection'));
  ipcMain.on('onda:player-event', (e, ev) => { if (player && e.sender === player.webContents) agent.playerEvent(ev); });
  ipcMain.handle('onda:sinks', async () => {
    if (!player || player.isDestroyed()) return [];
    try { return await player.webContents.executeJavaScript('window.__sinks ? window.__sinks() : []'); } catch (err) { return []; }
  });

  ipcMain.handle('onda:info', () => ({ port: agent.port, token: agent.localToken, error: agentError }));
  ipcMain.handle('onda:settings', () => getSettings());
  ipcMain.handle('onda:set', (e, key, value) => setSetting(String(key), value));
  ipcMain.handle('onda:open', (e, url) => { if (/^https?:\/\//i.test(url)) shell.openExternal(url); });
  ipcMain.handle('onda:update', (e, action) => {
    if (action === 'check') return checkUpdate();
    if (action === 'install') return installUpdate();
    return upd;
  });

  createTray();
  createPlayer();
  createWindow(HIDDEN);
  if (app.isPackaged) setInterval(() => checkUpdate(), 4 * 60 * 60 * 1000);
});

app.on('before-quit', () => { quitting = true; if (agent) agent.stop(); });
app.on('will-quit', () => { try { globalShortcut.unregisterAll(); } catch (e) { /* */ } });
app.on('window-all-closed', () => { if (quitting || !readSettings().tray) app.quit(); });
// Une mise à jour téléchargée s'installe quand on quitte Onda.
app.on('will-quit', () => {
  if (upd.status === 'ready' && upd.file && fs.existsSync(upd.file) && !installUpdate.done) {
    installUpdate.done = true;
    spawn(upd.file, ['--update', '--pid', String(process.pid), '--quiet'], { detached: true, stdio: 'ignore' }).unref();
  }
});
