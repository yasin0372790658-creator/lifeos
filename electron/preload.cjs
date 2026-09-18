// Electron preload script — exposes safe APIs to renderer via contextBridge
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('electronAPI', {
  // ─── Secure Storage (safeStorage) ───
  encryptString: (plainText) => ipcRenderer.invoke('safeStorage:encrypt', plainText),
  decryptString: (encrypted) => ipcRenderer.invoke('safeStorage:decrypt', encrypted),

  // ─── File System ───
  readFile: (filePath) => ipcRenderer.invoke('fs:readFile', filePath),
  writeFile: (filePath, content) => ipcRenderer.invoke('fs:writeFile', filePath, content),
  exists: (filePath) => ipcRenderer.invoke('fs:exists', filePath),
  mkdir: (dirPath) => ipcRenderer.invoke('fs:mkdir', dirPath),
  listEntries: (dirPath) => ipcRenderer.invoke('fs:listEntries', dirPath),

  // ─── OAuth 2.0 + PKCE (system browser, tokens returned to renderer) ───
  oauthStart: (params) => ipcRenderer.invoke('oauth:start', params),

  // ─── App Info ───
  getVersion: () => ipcRenderer.invoke('app:version'),
  getPlatform: () => ipcRenderer.invoke('app:platform'),
  getDataPath: () => ipcRenderer.invoke('app:dataPath'),

  // ─── Network ───
  // Bypass CORS by making HTTP requests from main process
  fetch: (url, options) => ipcRenderer.invoke('net:fetch', url, options),
})
