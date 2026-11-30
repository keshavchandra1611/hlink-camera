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
  const camIds = new Set(); // once a device has matched the camera name it stays pinned to the top

  const foundEl = $('ble-found');

  function deviceRow(d, isCam) {
    const li = document.createElement('li');
    if (isCam) li.className = 'camera-match';
    const label = document.createElement('span');
    label.textContent = `${isCam ? '★ ' : ''}${d.deviceName || '(unnamed)'} · ${d.deviceId.slice(0, 8)}`;
    const btn = document.createElement('button');
    btn.textContent = 'Connect';
    btn.addEventListener('click', () => {
      statusEl.textContent = 'Connecting…';
      window.api.ble.choose(d.deviceId).catch((e) => { statusEl.textContent = `error: ${e.message}`; });
    });
    li.append(label, btn);
    return li;
  }

  function renderDevices(devices) {
    lastDevices = devices;
    for (const d of devices) if (CAMERA_NAME.test(d.deviceName || '')) camIds.add(d.deviceId);
    const isCam = (d) => camIds.has(d.deviceId);
    // Cameras go in the box at the top of the panel; everything else in the list below.
    const cams = devices.filter(isCam);
    foundEl.textContent = '';
    foundEl.hidden = !cams.length;
    if (cams.length) {
      const title = document.createElement('strong');
      title.textContent = cams.length === 1 ? 'Camera found' : `${cams.length} cameras found`;
      const ul = document.createElement('ul');
      ul.className = 'list';
      for (const d of cams) ul.append(deviceRow(d, true));
      foundEl.append(title, ul);
    }
    listEl.textContent = '';
    const others = devices.filter((d) => !isCam(d) && (showUnnamed.checked || d.deviceName));
    statusEl.textContent = `${cams.length} camera, ${others.length} other devices shown of ${devices.length} found`;
    for (const d of others) listEl.append(deviceRow(d, false));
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

  // The selected camera is remembered by its ID (the IP can change), and shown in the box on top.
  let selected = null; // { uid, ip, name }

  function cell(cls, text) {
    const span = document.createElement('span');
    span.className = cls;
    span.textContent = text;
    return span;
  }

  function showSelected(status) {
    selectedEl.textContent = '';
    selectedEl.hidden = !selected;
    if (!selected) return;
    const title = document.createElement('div');
    title.className = 'sel-title';
    const label = document.createElement('span');
    label.textContent = 'Selected camera';
    const x = document.createElement('button');
    x.type = 'button';
    x.className = 'sel-x';
    x.textContent = '×';
    x.title = 'Unselect and forget this camera';
    x.setAttribute('aria-label', 'Unselect and forget this camera');
    x.addEventListener('click', () => {
      unselect().catch((e) => { statusEl.textContent = `error: ${e.message}`; });
    });
    title.append(label, x);
    const info = document.createElement('div');
    info.className = 'cam-info';
    info.append(cell('cam-ip', selected.ip));
    if (selected.name) info.append(cell('cam-name', selected.name));
    if (selected.uid) info.append(cell('cam-uid', selected.uid));
    if (status) info.append(cell(`cam-status ${status.ok ? 'ok' : 'bad'}`, status.text));
    selectedEl.append(title, info);
  }

  async function select(cam, { announce = true } = {}) {
    selected = { uid: cam.uid || '', ip: cam.ip, name: cam.name || '' };
    await window.api.settings.set('lastCameraIp', selected.ip);
    await window.api.settings.set('lastCamera', selected);
    showSelected();
    renderCards(lastFound);
    if (announce) document.dispatchEvent(new CustomEvent('camera-selected', { detail: { ip: selected.ip } }));
  }

  // Forget the selected camera: saved ID/IP, live view, and the camera settings form.
  async function unselect() {
    selected = null;
    await window.api.settings.set('lastCamera', null);
    await window.api.settings.set('lastCameraIp', null);
    try { await window.api.stream.stop(); } catch { /* not running */ }
    showSelected();
    renderCards(lastFound);
    document.dispatchEvent(new CustomEvent('camera-selected', { detail: { ip: null } }));
  }

  let lastFound = [];

  function cameraCard(c) {
    const li = document.createElement('li');
    li.className = 'cam-card';
    const isSel = selected && ((c.uid && c.uid === selected.uid) || c.ip === selected.ip);
    if (isSel) li.classList.add('selected');
    const info = document.createElement('div');
    info.className = 'cam-info';
    info.append(cell('cam-ip', c.ip));
    if (c.name) info.append(cell('cam-name', c.name));
    if (c.uid) info.append(cell('cam-uid', c.uid));
    const tags = document.createElement('div');
    tags.className = 'cam-tags';
    for (const src of c.sources) tags.append(cell('tag', src));
    info.append(tags);
    li.append(info);
    li.addEventListener('click', () => {
      select(c).catch((e) => { statusEl.textContent = `error: ${e.message}`; });
    });
    return li;
  }

  // Two tabs side by side: identified cameras (answered with an ID) and other devices (only a video port).
  let activeTab = 'cams';
  let counts = { cams: 0, other: 0 };

  function showTab(tab) {
    activeTab = tab;
    $('disc-tab-cams').classList.toggle('active', tab === 'cams');
    $('disc-tab-other').classList.toggle('active', tab === 'other');
    $('disc-cams').hidden = tab !== 'cams' || !counts.cams;
    listEl.hidden = tab !== 'other' || !counts.other;
  }

  function renderCards(cameras) {
    lastFound = cameras;
    const isCam = (c) => c.uid || c.sources.includes('hds');
    const cams = cameras.filter(isCam);
    const others = cameras.filter((c) => !isCam(c));
    counts = { cams: cams.length, other: others.length };
    for (const [ul, list] of [[$('disc-cams'), cams], [listEl, others]]) {
      ul.textContent = '';
      for (const c of list) ul.append(cameraCard(c));
    }
    $('disc-tab-cams').textContent = `Cameras (${cams.length})`;
    $('disc-tab-other').textContent = `Other (${others.length})`;
    $('disc-tabs').hidden = !cameras.length;
    // Stay on the current tab, unless it is empty and the other one has results.
    if (!counts[activeTab] && counts[activeTab === 'cams' ? 'other' : 'cams']) activeTab = activeTab === 'cams' ? 'other' : 'cams';
    showTab(activeTab);
  }
  $('disc-tab-cams').addEventListener('click', () => showTab('cams'));
  $('disc-tab-other').addEventListener('click', () => showTab('other'));
  const render = renderCards;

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

  // On start: show the saved camera, then look it up by ID so a changed IP is fixed automatically.
  (async () => {
    let saved = await window.api.settings.get('lastCamera');
    if (!saved) {
      const ip = await window.api.settings.get('lastCameraIp'); // older saves had only the IP
      if (ip) saved = { uid: '', ip, name: '' };
    }
    if (!saved) return;
    selected = saved;
    showSelected({ ok: false, text: saved.uid ? 'checking…' : 'not verified (no camera ID saved)' });
    if (!saved.uid) return;
    const { device } = await window.api.hds.find(saved.uid, 6000);
    if (!device) { showSelected({ ok: false, text: 'not answering. Is it on this Wi-Fi? Click Discover.' }); return; }
    if (device.ip !== saved.ip) {
      await select({ uid: device.uid, ip: device.ip, name: device.name });
      showSelected({ ok: true, text: 'online (address updated)' });
    } else {
      showSelected({ ok: true, text: 'online' });
    }
  })().catch(() => {});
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

// --- Clear saved data (header button) ---
(() => {
  const btn = document.getElementById('clear-memory');
  btn.addEventListener('click', async () => {
    if (!window.confirm('Forget the saved camera, its address, and the saved login? You will need to select the camera again.')) return;
    btn.disabled = true;
    try {
      await window.api.settings.clear();
      location.reload(); // every panel starts fresh
    } catch (err) {
      btn.disabled = false;
      window.alert(`Could not clear saved data: ${err.message}`);
    }
  });
})();

// --- Theme toggle: System / Light / Dark ---
(() => {
  const group = document.getElementById('theme-toggle');
  const buttons = [...group.querySelectorAll('button')];
  const mark = (mode) => buttons.forEach((b) => b.classList.toggle('active', b.dataset.theme === mode));
  for (const b of buttons) {
    b.addEventListener('click', () => window.api.theme.set(b.dataset.theme).then(mark).catch(() => {}));
  }
  window.api.theme.get().then(mark).catch(() => mark('system'));
})();
