const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('api', {
  getPathForFile: (file) => {
    try { return webUtils.getPathForFile(file); }
    catch (e) { return file && file.path ? file.path : ''; }
  },
  readFile: (filePath) => ipcRenderer.invoke('read-file', filePath),
  openFile: () => ipcRenderer.invoke('open-file'),
  onOpenFile: (callback) => ipcRenderer.on('file-opened', (_event, result) => callback(result)),
  getServerInfo: () => ipcRenderer.invoke('get-server-info'),
  toggleServer: () => ipcRenderer.invoke('toggle-server'),
  setCurrent: (data) => ipcRenderer.invoke('set-current', data),
  onApiLoad: (callback) => ipcRenderer.on('api-load', (_event, result) => callback(result)),
  onShowApiPanel: (callback) => ipcRenderer.on('show-api-panel', () => callback())
});
