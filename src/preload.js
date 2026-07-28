const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('interviewAPI', {
  list: () => ipcRenderer.invoke('interviews:list'),
  get: (id) => ipcRenderer.invoke('interviews:get', id),
  delete: (id) => ipcRenderer.invoke('interviews:delete', id),
  retry: (id) => ipcRenderer.invoke('interviews:retry', id),
  getLog: (id) => ipcRenderer.invoke('interviews:log', id),
  saveRecording: (payload) => ipcRenderer.invoke('recording:save', payload),
  openDataFolder: () => ipcRenderer.invoke('app:open-data-folder'),
  runtimeStatus: () => ipcRenderer.invoke('runtime:status'),
  installRuntime: () => ipcRenderer.invoke('runtime:install'),
  onChanged: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('interviews:changed', listener);
    return () => ipcRenderer.removeListener('interviews:changed', listener);
  },
  onProgress: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('transcription:progress', listener);
    return () => ipcRenderer.removeListener('transcription:progress', listener);
  }
});
