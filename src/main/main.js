const { app, BrowserWindow, ipcMain, safeStorage } = require('electron');
const { createSettings } = require('./settings');
const { discoverCameras } = require('./discovery');
const { createBleChooser } = require('./ble-chooser');
const path = require('node:path');

function createWindow() {
  const win = new BrowserWindow({
    width: 1100,
    height: 720,
    title: 'Desk Camera',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.webContents.on('select-bluetooth-device', (event, deviceList, callback) => bleChooser.onSelect(event, deviceList, callback));
  win.loadFile(path.join(__dirname, '../renderer/index.html'));
  return win;
}

ipcMain.handle('ping', () => 'pong');

const bleChooser = createBleChooser();
ipcMain.handle('ble:devices', () => bleChooser.list());
ipcMain.handle('ble:choose', (_e, id) => bleChooser.choose(id));
ipcMain.handle('ble:cancel', () => bleChooser.cancel());

ipcMain.handle('discovery:run', async () => {
  try {
    return await discoverCameras();
  } catch (err) {
    return { cameras: [], error: err.message };
  }
});

let settings;
function registerSettingsIpc() {
  settings = createSettings({ dir: app.getPath('userData'), safeStorage });
  ipcMain.handle('settings:get', (_e, key) => settings.get(key));
  ipcMain.handle('settings:set', (_e, key, value) => settings.set(key, value));
  ipcMain.handle('settings:setCredentials', (_e, user, pass) => settings.setCredentials(user, pass));
  ipcMain.handle('settings:getCredentials', () => settings.getCredentials());
}

app.whenReady().then(() => {
  registerSettingsIpc();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
