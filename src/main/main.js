const { app, BrowserWindow, ipcMain, safeStorage, nativeTheme } = require('electron');
const { createSettings } = require('./settings');
const { discoverCameras } = require('./discovery');
const { createStreamController } = require('./stream/controller');
const { createStreamServer } = require('./stream/server');
const { startFfmpeg } = require('./stream/ffmpeg');
const { probeCodec, probePath } = require('./stream/rtsp');
const { createBleChooser } = require('./ble-chooser');
const { findCamera, searchRound } = require('./discovery/hds');
const { createCameraApi, PROFILES } = require('./camera/api');
const path = require('node:path');

let mainWin = null;
let streamController = null;

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 640,
    title: 'Desk Camera',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.webContents.on('select-bluetooth-device', (event, deviceList, callback) => bleChooser.onSelect(event, deviceList, callback));
  mainWin = win;
  win.on('closed', () => {
    if (mainWin === win) mainWin = null;
    if (streamController) streamController.stop();
  });
  win.loadFile(path.join(__dirname, '../renderer/index.html'));
  return win;
}

ipcMain.handle('ping', () => 'pong');

const bleChooser = createBleChooser();
ipcMain.handle('ble:devices', () => bleChooser.list());
ipcMain.handle('ble:choose', (_e, id) => bleChooser.choose(id));
ipcMain.handle('ble:cancel', () => bleChooser.cancel());

let hdsRun = 0; // generation counter: a newer search/cancel stops older loops
ipcMain.handle('hds:find', async (_e, { uid, totalMs } = {}) => {
  const mine = ++hdsRun;
  const res = await findCamera({
    wantUid: uid,
    totalMs: totalMs || 90000,
    shouldStop: () => mine !== hdsRun,
    onRound: ({ round }) => {
      if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('hds:round', { round });
    },
  });
  return { device: res.device, rounds: res.rounds, cancelled: mine !== hdsRun };
});
ipcMain.handle('hds:cancel', () => { hdsRun += 1; });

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
  ipcMain.handle('settings:clear', () => {
    if (streamController) streamController.stop();
    hdsRun += 1; // cancel any running camera search
    const theme = settings.get('theme');
    settings.clear();
    if (theme) settings.set('theme', theme); // the look of the app is not camera data, keep it
  });

  // Theme: 'system' | 'light' | 'dark'. nativeTheme drives prefers-color-scheme in the window.
  const THEMES = ['system', 'light', 'dark'];
  const savedTheme = settings.get('theme');
  nativeTheme.themeSource = THEMES.includes(savedTheme) ? savedTheme : 'system';
  ipcMain.handle('theme:get', () => nativeTheme.themeSource);
  ipcMain.handle('theme:set', (_e, mode) => {
    if (!THEMES.includes(mode)) throw new Error('theme must be system, light or dark');
    nativeTheme.themeSource = mode;
    settings.set('theme', mode);
    return mode;
  });

  streamController = createStreamController({
    makeServer: (hooks) => createStreamServer({ startFfmpeg, probeCodec, ...hooks }),
    send: (event) => {
      if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('stream:status', event);
    },
    getCredentials: () => settings.getCredentials(),
    discover: discoverCameras,
    saveIp: (ip) => settings.set('lastCameraIp', ip),
    getPath: () => settings.get('rtspPath'),
    savePath: (p) => settings.set('rtspPath', p),
    probePath,
  });
  ipcMain.handle('stream:start', async (_e, { ip } = {}) => {
    try {
      await streamController.start({ ip });
    } catch (err) {
      if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('stream:status', { state: 'error', message: err.message });
    }
  });
  ipcMain.handle('stream:stop', () => streamController.stop());

  // Camera settings (same calls as the camera's own web page). Writes only happen on an explicit Apply click.
  const cameraApi = createCameraApi();
  const camCreds = () => {
    const c = settings.getCredentials();
    return c ? { user: c.user, pass: c.pass } : { user: 'admin', pass: 'admin' }; // factory default
  };
  // Use the given/saved IP; if none is saved yet, ask the network once (UDP discovery) and remember it.
  const camIp = async (ip) => {
    const known = ip || settings.get('lastCameraIp');
    if (known) return known;
    const found = (await searchRound({ durationMs: 4000 }))[0];
    if (!found || !found.ip) throw new Error('No camera selected and none answered on this network. Use the Find on network panel.');
    settings.set('lastCameraIp', found.ip);
    return found.ip;
  };
  const wrap = async (fn) => {
    try { return { ok: true, value: await fn() }; } catch (err) { return { ok: false, error: err.message }; }
  };
  ipcMain.handle('camera:getVideo', (_e, { ip } = {}) => wrap(async () => {
    const target = await camIp(ip);
    return { ip: target, video: await cameraApi.getVideo(target, camCreds()), profiles: PROFILES };
  }));
  ipcMain.handle('camera:setVideo', (_e, { ip, stream1, stream2, profile } = {}) => wrap(async () => {
    const target = await camIp(ip);
    const creds = camCreds();
    const current = await cameraApi.getVideo(target, creds);
    const replies = [];
    if (stream1) replies.push(await cameraApi.setStream(target, 1, stream1, creds));
    if (stream2) replies.push(await cameraApi.setStream(target, 2, stream2, creds));
    if (Number.isInteger(profile) && profile !== current.profile) {
      replies.push(await cameraApi.setCodec(target, { videomode: current.videomode, vinorm: current.vinorm, profile }, creds));
    }
    return { replies };
  }));
}

app.whenReady().then(() => {
  registerSettingsIpc();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

function stopStream() {
  if (streamController) streamController.stop();
}
app.on('before-quit', stopStream);
app.on('will-quit', stopStream);

app.on('window-all-closed', () => {
  // Quit fully on window close (also on macOS in dev) so nothing stays in memory.
  if (process.platform !== 'darwin' || !app.isPackaged) app.quit();
});
