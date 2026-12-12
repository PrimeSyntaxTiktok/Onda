const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('ondaDesktop', {
  info: () => ipcRenderer.invoke('onda:info'),
  settings: () => ipcRenderer.invoke('onda:settings'),
  setSetting: (key, value) => ipcRenderer.invoke('onda:set', key, value),
  openExternal: url => ipcRenderer.invoke('onda:open', url),
  update: action => ipcRenderer.invoke('onda:update', action),
  sinks: () => ipcRenderer.invoke('onda:sinks'),
  onUpdate: cb => {
    ipcRenderer.on('onda:update', (_e, state) => cb(state));
    ipcRenderer.invoke('onda:update', 'state').then(cb);
  },
});
