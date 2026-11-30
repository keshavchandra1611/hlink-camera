const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  ping: () => ipcRenderer.invoke('ping'),
  ble: {
    devices: () => ipcRenderer.invoke('ble:devices'),
    choose: (deviceId) => ipcRenderer.invoke('ble:choose', deviceId),
    cancel: () => ipcRenderer.invoke('ble:cancel'),
  },
  discovery: {
    run: () => ipcRenderer.invoke('discovery:run'),
  },
  settings: {
    get: (key) => ipcRenderer.invoke('settings:get', key),
    set: (key, value) => ipcRenderer.invoke('settings:set', key, value),
    setCredentials: (user, pass) => ipcRenderer.invoke('settings:setCredentials', user, pass),
    getCredentials: () => ipcRenderer.invoke('settings:getCredentials'),
  },
});
