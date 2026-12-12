'use strict';
// TikTok LIVE Studio : Onda déclenche ses fonctions par les raccourcis clavier globaux
// que l'utilisateur règle dans LIVE Studio (Paramètres › Raccourcis). Les raccourcis et
// les noms de scènes sont lus (lecture seule) dans la configuration locale de LIVE Studio.
const fs = require('fs');
const path = require('path');

// id Onda, clé LIVE Studio, libellé, icône, raccourci par défaut de LIVE Studio
const TIKTOK_ACTS = [
  ['start', 'Start Stream', 'Démarrer le LIVE', 'live', null],
  ['stop', 'Stop Stream', 'Arrêter le LIVE', 'flag', null],
  ['highlight', 'Highlight your moment', 'Mettre en avant un temps fort', 'star', 'ctrl+h'],
  ['wave', 'ENTER_ROOM_WAVE', 'Saluer tes spectateurs', 'wave', 'alt+h'],
  ['pollQuick', 'Quick Poll', 'Sondage rapide', 'chat', 'ctrl+alt+q'],
  ['pollText', 'Text Poll', 'Sondage texte', 'chat', 'ctrl+alt+t'],
  ['chat', 'TOGGLE_COMMENT_PANEL', 'Détacher / replacer le chat', 'bubble', 'ctrl+alt+o'],
  ['chatZoom', 'LIVE_CHAT_CONTENT_ZOOM', 'Zoom rapide du chat', 'search', null],
  ['chatInput', 'LIVE_CHAT_ADD_COMMENT', 'Saisie de commentaire', 'type', null],
  ['activity', 'LIVE_CHAT_SHOW_ACTIVITY', 'Section Activité', 'bell', null],
  ['camera', 'Turn off the camera', 'Activer / désactiver la caméra', 'cam', null],
  ['mic', 'Input device mute', 'Micro de LIVE Studio', 'micOff', null],
  ['speaker', 'Output device mute', 'Son de sortie de LIVE Studio', 'speakerOff', null],
  ['record', 'Start Local Recording', 'Enregistrement local', 'rec', null],
  ['gallery', 'OPEN_REPLAY_GALLERY', 'Galerie d’enregistrements', 'film', 'ctrl+g'],
  ['treasure', 'Enter Treasure Box', 'Créer un coffre au trésor', 'gift', null],
  ['guess', 'MANAGE_GUESSING_GAME', 'Jeu de devinettes', 'dice', 'ctrl+alt+g'],
  ['guessQuick', 'CREATE_QUICKLY_GUESSING', 'Lancer la devinette suggérée', 'dice', 'ctrl+alt+c'],
  ['wishes', 'TOGGLE_VIEWER_WISHES', 'Vœux des spectateurs', 'sparkle', null],
  ['alert', 'Close Alert', 'Supprimer la source d’alerte', 'x', null],
  // Seulement par la liaison directe avec LIVE Studio (pas de raccourci clavier)
  ['pause', null, 'Mettre le LIVE en pause / reprendre', 'pause', null],
  ['pollGift', null, 'Vote avec cadeau', 'gift', null],
  ['goal', null, 'Objectif du LIVE', 'flag', null],
  ['cohost', null, 'Co-animation', 'users', null],
  ['multiguest', null, 'Multi-invités', 'users', null],
  ['goodybag', null, 'Sac de cadeaux', 'gift', null],
];
const SCENE_PREFIX = 'Switch to Scene:';
// Raccourcis proposés quand LIVE Studio n'en a pas. LIVE Studio exige Ctrl + 1 ou 2 autres touches (3 au total).
// Ctrl + Alt + lettre, sans E ni la rangée des chiffres (AltGr sur clavier AZERTY : €, ~, #…),
// et sans les lettres déjà prises par LIVE Studio (Q, T, O, G, C) ; pavé numérique pour les scènes.
const SUGGEST = { gallery: 'ctrl+g', start: 'ctrl+alt+l', stop: 'ctrl+alt+k', camera: 'ctrl+alt+v', mic: 'ctrl+alt+m', speaker: 'ctrl+alt+s', record: 'ctrl+alt+r', treasure: 'ctrl+alt+b', wishes: 'ctrl+alt+w', alert: 'ctrl+alt+x', chatZoom: 'ctrl+alt+z', chatInput: 'ctrl+alt+i', activity: 'ctrl+alt+a' };
const sceneSuggest = i => (i < 9 ? 'ctrl+alt+num' + (i + 1) : i < 21 ? 'ctrl+alt+f' + (i - 8) : null);

function toCombo(keycode) {
  if (!Array.isArray(keycode) || !keycode.length) return null;
  const map = { control: 'ctrl', ctrl: 'ctrl', alt: 'alt', option: 'alt', shift: 'shift', command: 'win', cmd: 'win', super: 'win', meta: 'win', commandorcontrol: 'ctrl', cmdorctrl: 'ctrl', plus: '=', space: 'space', return: 'enter', enter: 'enter', esc: 'esc', escape: 'esc' };
  const out = keycode.map(k => { const l = String(k).toLowerCase().replace(/\s/g, ''); return map[l] || l; });
  return out.every(k => /^[a-z0-9]+$|^[=\-.,/]$/.test(k)) ? out.join('+') : null;
}

class TikTok {
  constructor() {
    this.file = path.join(process.env.APPDATA || '', 'TikTok LIVE Studio', 'TTStore', 'services.json');
    this.mtime = 0;
    this.data = { found: false, hotkeys: {}, scenes: [], global: true };
    this.checked = 0;
  }

  // Relit la configuration de LIVE Studio si elle a changé ; renvoie true en cas de changement
  refresh(force) {
    const now = Date.now();
    if (!force && now - this.checked < 3000) return false;
    this.checked = now;
    let st;
    try { st = fs.statSync(this.file); } catch (e) {
      const changed = this.data.found;
      this.data = { found: false, hotkeys: {}, scenes: [], global: true };
      this.mtime = 0;
      return changed;
    }
    if (st.mtimeMs === this.mtime && !force) return false;
    this.mtime = st.mtimeMs;
    try {
      const d = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      const ss = (d.StreamSetting && d.StreamSetting.state) || {};
      const hotkeys = {};
      (Array.isArray(ss.hotkeys) ? ss.hotkeys : []).forEach(h => { if (h && typeof h.key === 'string') { const c = toCombo(h.keycode); if (c) hotkeys[h.key] = c; } });
      const src = (d.SourceService && d.SourceService.state) || {};
      const all = (Array.isArray(src.scenes) ? src.scenes : []).filter(s => s && s.id && typeof s.name === 'string');
      const idx = {};
      const scenes = all.slice(0, 40).map(s => {
        const o = s.orientation === 'horizontal' ? 'horizontal' : 'vertical';
        const i = idx[o] = (idx[o] === undefined ? 0 : idx[o] + 1);
        return { id: String(s.id).slice(0, 60), name: s.name.slice(0, 60), orientation: o, i };
      });
      // vertical (format TikTok) d'abord ; nom unique pour distinguer les doublons horizontaux
      scenes.sort((a, b) => (a.orientation === b.orientation ? 0 : a.orientation === 'vertical' ? -1 : 1));
      scenes.forEach(sc => { sc.key = scenes.filter(x => x.name === sc.name).length > 1 && sc.orientation === 'horizontal' ? sc.name + ' (horizontal)' : sc.name; });
      this.data = { found: true, hotkeys, scenes, global: ss.disableHotkeys !== true };
    } catch (e) {
      // fichier en cours d'écriture : on garde les dernières valeurs
      this.mtime = 0;
      return false;
    }
    return true;
  }

  // Raccourci à envoyer pour une étape { a, scene, i }, ou null
  comboFor(s, over) {
    over = over || {};
    if (s.a === 'scene') {
      const sc = this.findScene(s);
      if (!sc) return null;
      return over['scene:' + sc.key] || this.data.hotkeys[SCENE_PREFIX + sc.i] || null;
    }
    const def = TIKTOK_ACTS.find(x => x[0] === s.a);
    if (!def) return null;
    if (over[def[0]]) return over[def[0]];
    if (def[1] && this.data.hotkeys[def[1]]) return this.data.hotkeys[def[1]];
    return this.data.found ? null : def[4];
  }

  findScene(s) {
    const list = this.data.scenes;
    if (s.scene) { const byName = list.find(x => x.key === s.scene) || list.find(x => x.name === s.scene); if (byName) return byName; }
    if (Number.isInteger(s.i) && list[s.i]) return list[s.i];
    return null;
  }

  label(s) {
    if (s.a === 'scene') { const sc = this.findScene(s); return 'Passer à la scène ' + (sc ? '« ' + sc.key + ' »' : (s.scene || (Number.isInteger(s.i) ? s.i + 1 : ''))); }
    const def = TIKTOK_ACTS.find(x => x[0] === s.a);
    return def ? def[2] : 'LIVE Studio';
  }

  // Vue envoyée aux télécommandes
  view(over) {
    over = over || {};
    const acts = {}, ls = {}, own = {};
    TIKTOK_ACTS.forEach(([id]) => { acts[id] = this.comboFor({ a: id }, over); ls[id] = this.comboFor({ a: id }, {}); if (over[id]) own[id] = true; });
    return {
      found: this.data.found,
      global: this.data.global,
      acts, ls, own,
      suggest: SUGGEST,
      scenes: this.data.scenes.map((sc, n) => {
        const mine = over['scene:' + sc.key] || null, theirs = this.data.hotkeys[SCENE_PREFIX + sc.i] || null;
        return { name: sc.key, orientation: sc.orientation, combo: mine || theirs, ls: theirs, own: !!mine, suggest: sceneSuggest(n) };
      }),
    };
  }
}

module.exports = { TikTok, TIKTOK_ACTS };
