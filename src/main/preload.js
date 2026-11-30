const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  ping: () => ipcRenderer.invoke('ping'),
  settings: {
    get: (key) => ipcRenderer.invoke('settings:get', key),
    set: (key, value) => ipcRenderer.invoke('settings:set', key, value),
    setCredentials: (user, pass) => ipcRenderer.invoke('settings:setCredentials', user, pass),
    getCredentials: () => ipcRenderer.invoke('settings:getCredentials'),
  },
});
