const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('nexoraDesktop', {
  platform: process.platform,
  // Referer / User-Agent do canal que está tocando (null limpa)
  setHeaders: h => ipcRenderer.send('nx:headers', h || null),
});
