// Pont du lecteur de sons : reçoit les ordres de l'agent, renvoie l'état de lecture.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('ondaPlayer', {
  on: cb => ipcRenderer.on('onda:play', (_e, msg) => cb(msg)),
  emit: ev => ipcRenderer.send('onda:player-event', ev),
});
