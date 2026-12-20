const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('deskcat', {
  get: () => ipcRenderer.invoke('ui:get'),
  set: (patch) => ipcRenderer.invoke('ui:set', patch),
  action: (name) => ipcRenderer.invoke('ui:action', name),
});
