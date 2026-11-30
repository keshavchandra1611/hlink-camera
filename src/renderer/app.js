(async () => {
  const status = document.getElementById('status');
  try {
    status.textContent = (await window.api.ping()) === 'pong' ? 'ready' : 'unexpected reply';
  } catch (err) {
    status.textContent = `error: ${err.message}`;
  }
})();

// --- Bluetooth panel ---
(() => {
  const $ = (id) => document.getElementById(id);
  const scanBtn = $('ble-scan');
  const cancelBtn = $('ble-cancel');
  const listEl = $('ble-devices');
  const statusEl = $('ble-status');
  const dumpEl = $('ble-dump');
  const copyBtn = $('ble-copy');
  let pollTimer = null;

  const CAMERA_NAME = /hlink|ssau|480318/i;
  const showUnnamed = $('ble-show-unnamed');
  let lastDevices = [];

  function renderDevices(devices) {
    lastDevices = devices;
    listEl.textContent = '';
    const isCam = (d) => CAMERA_NAME.test(d.deviceName || '');
    const named = (d) => !!d.deviceName;
    const shown = devices
      .filter((d) => showUnnamed.checked || named(d))
      .sort((a, b) => Number(isCam(b)) - Number(isCam(a)));
    statusEl.textContent = `${shown.length} shown of ${devices.length} found`;
    for (const d of shown) {
      const li = document.createElement('li');
      if (isCam(d)) li.className = 'camera-match';
      const label = document.createElement('span');
      label.textContent = `${isCam(d) ? '★ ' : ''}${d.deviceName || '(unnamed)'} · ${d.deviceId.slice(0, 8)}`;
      const btn = document.createElement('button');
      btn.textContent = 'Connect';
      btn.addEventListener('click', () => {
        statusEl.textContent = 'Connecting…';
        window.api.ble.choose(d.deviceId).catch((e) => { statusEl.textContent = `error: ${e.message}`; });
      });
      li.append(label, btn);
      listEl.append(li);
    }
  }
  showUnnamed.addEventListener('change', () => renderDevices(lastDevices));

  function stopPolling() {
    clearInterval(pollTimer);
    pollTimer = null;
    renderDevices([]);
  }

  scanBtn.addEventListener('click', async () => {
    scanBtn.disabled = true;
    cancelBtn.hidden = false;
    dumpEl.hidden = true;
    copyBtn.hidden = true;
    statusEl.classList.remove('error');
    statusEl.textContent = 'Scanning…';
    pollTimer = setInterval(() => {
      window.api.ble.devices().then(renderDevices).catch(() => {});
    }, 500);
    try {
      const info = await window.BleExplorer.exploreDevice();
      dumpEl.textContent = window.BleExplorer.formatDump(info);
      dumpEl.hidden = false;
      copyBtn.hidden = false;
      statusEl.textContent = `Connected to ${info.name}: ${info.services.length} services`;
    } catch (err) {
      statusEl.classList.add('error');
      if (err && err.name === 'NotFoundError') statusEl.textContent = 'No device chosen (cancelled or none found).';
      else if (err && err.name === 'SecurityError') statusEl.textContent = `Bluetooth permission denied: ${err.message}`;
      else statusEl.textContent = `error: ${err && err.message ? err.message : err}`;
    } finally {
      stopPolling();
      scanBtn.disabled = false;
      cancelBtn.hidden = true;
    }
  });

  cancelBtn.addEventListener('click', () => { window.api.ble.cancel().catch(() => {}); });

  copyBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(dumpEl.textContent);
      statusEl.textContent = 'Copied.';
    } catch (err) {
      statusEl.textContent = `Copy failed: ${err.message}`;
    }
  });
})();

// --- Discovery panel ---
(() => {
  const $ = (id) => document.getElementById(id);
  const runBtn = $('disc-run');
  const listEl = $('disc-list');
  const statusEl = $('disc-status');
  const selectedEl = $('disc-selected');

  function showSelected(ip) {
    selectedEl.textContent = ip ? `Selected: ${ip}` : '';
  }

  function select(ip) {
    return window.api.settings.set('lastCameraIp', ip).then(() => {
      showSelected(ip);
      document.dispatchEvent(new CustomEvent('camera-selected', { detail: { ip } }));
    });
  }

  function render(cameras) {
    listEl.textContent = '';
    for (const c of cameras) {
      const li = document.createElement('li');
      const label = document.createElement('span');
      label.textContent = `${c.ip}${c.name ? ` (${c.name})` : ''} [${c.sources.join(', ')}]`;
      const btn = document.createElement('button');
      btn.textContent = 'Use this camera';
      btn.addEventListener('click', () => {
        select(c.ip).catch((e) => { statusEl.textContent = `error: ${e.message}`; });
      });
      li.append(label, btn);
      listEl.append(li);
    }
  }

  runBtn.addEventListener('click', async () => {
    runBtn.disabled = true;
    statusEl.classList.remove('error');
    statusEl.textContent = 'Searching the network…';
    try {
      const { cameras, error } = await window.api.discovery.run();
      render(cameras);
      if (error) {
        statusEl.classList.add('error');
        statusEl.textContent = error;
      } else {
        statusEl.textContent = cameras.length ? `Found ${cameras.length}. Pick one.` : 'No cameras found.';
      }
    } catch (err) {
      statusEl.classList.add('error');
      statusEl.textContent = `error: ${err.message}`;
    } finally {
      runBtn.disabled = false;
    }
  });

  window.api.settings.get('lastCameraIp').then(showSelected).catch(() => {});
})();

// --- Live view panel ---
(() => {
  const $ = (id) => document.getElementById(id);
  const startBtn = $('live-start');
  const stopBtn = $('live-stop');
  const cameraEl = $('live-camera');
  const authForm = $('live-auth');
  const statusEl = $('live-status');
  const video = $('live-video');
  let ip = null;

  function setStatus(text, isError) {
    statusEl.textContent = text;
    statusEl.classList.toggle('error', Boolean(isError));
  }

  function showCamera(value) {
    ip = value || null;
    cameraEl.textContent = ip ? `Camera: ${ip}` : 'No camera selected';
  }

  async function start() {
    if (!ip) { setStatus('Select a camera in the discovery panel first.', true); return; }
    startBtn.disabled = true;
    stopBtn.disabled = false;
    authForm.hidden = true;
    setStatus('connecting');
    try {
      await window.api.stream.start(ip);
    } catch (err) {
      setStatus(`error: ${err.message}`, true);
      startBtn.disabled = false;
      stopBtn.disabled = true;
    }
  }

  function stop() {
    window.Player.stop();
    window.api.stream.stop().catch(() => {});
    startBtn.disabled = false;
    stopBtn.disabled = true;
    authForm.hidden = true;
    setStatus('');
  }

  window.api.stream.onStatus((ev) => {
    if (ev.port) {
      window.Player.play({ video, port: ev.port, token: ev.token, onStatus: (s) => setStatus(s, s.startsWith('error')) });
      return;
    }
    switch (ev.state) {
      case 'auth-required':
        window.Player.stop();
        authForm.hidden = false;
        startBtn.disabled = false;
        stopBtn.disabled = true;
        setStatus('This camera needs a username and password.', true);
        break;
      case 'reconnecting':
        setStatus('reconnecting');
        break;
      case 'error':
        window.Player.stop();
        startBtn.disabled = false;
        stopBtn.disabled = true;
        setStatus(`error: ${ev.message || 'unknown'}`, true);
        break;
      case 'live':
        break; // the player reports live once video data actually arrives
      default:
        setStatus(ev.message || ev.state);
    }
  });

  authForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const user = $('live-user');
    const pass = $('live-pass');
    try {
      await window.api.settings.setCredentials(user.value, pass.value);
      pass.value = '';
      await start();
    } catch (err) {
      setStatus(`error: ${err.message}`, true);
    }
  });

  startBtn.addEventListener('click', start);
  stopBtn.addEventListener('click', stop);
  document.addEventListener('camera-selected', (e) => showCamera(e.detail.ip));
  window.api.settings.get('lastCameraIp').then(showCamera).catch(() => showCamera(null));
})();
