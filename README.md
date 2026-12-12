# Onda

Télécommande audio pour les lives TikTok (TikTok LIVE Studio) : micro, volume du PC, musique et chaque application, depuis un téléphone Android, le PC ou un navigateur.

- **Windows** : application Electron + moteur audio `engine/` (C#, Windows Core Audio : volume maître, micro, sessions par appli, sessions média, touches). L'agent (`electron/agent.js`) sert la télécommande web et une API WebSocket sur le port 47800 du réseau local, protégée par appairage (code à 6 chiffres / QR code).
- **Android** : Capacitor 6 (`android/`), même interface que le web (`app/`).
- **Navigateur** : la télécommande est servie par le PC lui-même (`http://<ip-du-pc>:47800`). La version GitHub Pages sert de page de présentation et de démo (`#demo`).

Fonctions : micro avec anneau de niveau, mixeur par appli (solo, ducking automatique, limiteur), lecture en cours (progression, aléatoire, répétition), scènes avec annulation, deck de sons (15 intégrés + sons envoyés), voix du PC, actions en plusieurs étapes, coupure d'urgence, chrono et minuteur, favoris, raccourcis clavier globaux.

**Stream Deck** (1.2.0) : profils et pages de touches entièrement configurables (icône, emoji ou image, couleur, taille, état lumineux, appui long, confirmation, raccourci clavier), mode plein écran pour transformer un téléphone ou une tablette en console, 29 types d'étapes (son, scène, micro, volume, OBS, touches, texte, appli, site, webhook, compteur, bandeau, minuteur, Windows…), compteurs avec objectif, automatisations (toutes les X minutes, à heure fixe, début/fin de live, paliers de compteur, micro, scènes OBS…), pilotage de **TikTok LIVE Studio** par sa liaison locale Stream Deck (`electron/ttls.js`, socket.io sur 127.0.0.1:28189) et, en secours, par ses raccourcis clavier globaux (`electron/tiktok.js` lit en lecture seule les raccourcis et les scènes dans `%APPDATA%\TikTok LIVE Studio\TTStore\services.json`), OBS Studio facultatif (WebSocket v5, `electron/obs.js`), sauvegarde/restauration de la configuration.

- **Sons et voix** : joués par une fenêtre cachée (`app/player.html`, WebAudio + synthèse vocale), sortie choisie dans Réglages.
- **Incrustation vidéo** : `http://127.0.0.1:47800/overlay.html` (lecture seule, depuis le PC uniquement) ; options `?style=mini`, `?only=music,chrono,timer,mic,banner,counters,rec`, `?pos=bottom-right`, `?hidepaused`, `?demo`.

## Développement
```
npm install --ignore-scripts      # puis copier node_modules/electron/dist depuis un autre projet si besoin
npm run engine                     # compile engine/ (dotnet SDK 8+)
npm start                          # application Windows
npm run agent                      # agent seul (sans fenêtre), pour tester dans un navigateur
```

## Publier une version
1. Écrire `release-notes/vX.Y.Z.md`.
2. `python scripts/release.py X.Y.Z` : commit, tag et push. GitHub Actions compile l'installateur Windows et l'APK signé puis publie la release.

La clé de signature Android est dans `signing/` (hors Git) : ne jamais la régénérer.
