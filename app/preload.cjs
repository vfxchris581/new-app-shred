// Exposes a minimal, safe API to the renderer.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('shredApi', {
  storage: {
    read: (name) => ipcRenderer.sendSync('store:read', name),
    write: (name, text) => ipcRenderer.sendSync('store:write', name, text),
    remove: (name) => ipcRenderer.sendSync('store:remove', name),
    exists: (name) => ipcRenderer.sendSync('store:exists', name),
  },
  dataDir: ipcRenderer.sendSync('store:dir'),
  saveFile: (bytes, defaultName, filters) => ipcRenderer.invoke('file:save', bytes, defaultName, filters),
  openFile: (filters) => ipcRenderer.invoke('file:open', filters),
  askLLM: (endpoint, model, prompt) => ipcRenderer.invoke('llm:ask', endpoint, model, prompt),
  onBeforeQuit: (fn) => ipcRenderer.on('app:before-quit', () => { fn(); ipcRenderer.send('app:quit-ready'); }),
});
