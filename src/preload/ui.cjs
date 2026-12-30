const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('nobody', {
  run: (name, data) => ipcRenderer.invoke('ui:run', name, data),
  on: listener => ipcRenderer.on('ui:event', (_, name, data) => listener(name, data))
})
