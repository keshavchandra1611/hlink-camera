// Wi-Fi setup wizard for the HLINK camera.
// 1 find camera over Bluetooth -> 2 camera scans Wi-Fi -> 3 pick network + password
// -> 4 send credentials -> 5 camera joins Wi-Fi -> 6 find it on the network (UDP discovery).
(() => {
  const H = window.Hlink;
  const $ = (id) => document.getElementById(id);
  const el = {
    find: $('wf-find'), cancel: $('wf-cancel'), devices: $('wf-devices'), status: $('wf-status'),
    step2: $('wf-step2'), uid: $('wf-uid'), scan: $('wf-scan'), networks: $('wf-networks'),
    ssid: $('wf-ssid'), pass: $('wf-pass'), send: $('wf-send'), progress: $('wf-progress'),
    result: $('wf-result'),
  };
  const dec = new TextDecoder();
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const bytesOf = (dv) => new Uint8Array(dv.buffer.slice(dv.byteOffset, dv.byteOffset + dv.byteLength));

  let roundHandler = null;
  window.api.hds.onRound((info) => { if (roundHandler) roundHandler(info); });

  let session = null; // { device, server, uid, cmd, res }
  let pollTimer = null;
  let busy = false;

  function say(text, isError = false) {
    el.status.textContent = text;
    el.status.classList.toggle('error', isError);
  }

  function stopPolling() { clearInterval(pollTimer); pollTimer = null; }

  function renderDevices(list) {
    el.devices.textContent = '';
    for (const d of list) {
      const li = document.createElement('li');
      const label = document.createElement('span');
      label.textContent = `${d.deviceName || '(unnamed)'} · ${d.deviceId.slice(0, 8)}`;
      const btn = document.createElement('button');
      btn.textContent = 'Connect';
      btn.addEventListener('click', () => {
        say('Connecting…');
        window.api.ble.choose(d.deviceId).catch((e) => say(`error: ${e.message}`, true));
      });
      li.append(label, btn);
      el.devices.append(li);
    }
  }

  async function disconnect() {
    if (session && session.device && session.device.gatt.connected) {
      try { session.device.gatt.disconnect(); } catch { /* ignore */ }
    }
  }

  // 1. Find the camera (Bluetooth name HLINK) and read its UID.
  async function findCamera() {
    if (busy) return;
    busy = true;
    el.find.disabled = true;
    el.cancel.hidden = false;
    el.step2.hidden = true;
    el.result.textContent = '';
    await disconnect();
    session = null;
    say('Looking for a camera named HLINK… (power-cycle the camera if none appears)');
    stopPolling();
    pollTimer = setInterval(() => window.api.ble.devices().then(renderDevices).catch(() => {}), 500);
    try {
      if (!navigator.bluetooth) throw new Error('Web Bluetooth is not available in this window');
      const device = await navigator.bluetooth.requestDevice({
        filters: [{ name: H.ADVERT_NAME }],
        optionalServices: [H.UUID.service],
      });
      stopPolling();
      el.devices.textContent = '';
      say('Connected. Reading camera ID…');
      const server = await device.gatt.connect();
      const svc = await server.getPrimaryService(H.UUID.service);
      const uidCh = await svc.getCharacteristic(H.UUID.uid);
      const cmd = await svc.getCharacteristic(H.UUID.command);
      const res = await svc.getCharacteristic(H.UUID.result);
      let uid = '';
      try { uid = H.uidFromRaw(dec.decode(await uidCh.readValue())); } catch { /* not fatal, fall back to first discovery reply */ }
      session = { device, server, uid, cmd, res };
      el.uid.textContent = uid ? `Camera ID: ${uid}` : 'Camera ID: (could not read)';
      el.step2.hidden = false;
      say('Camera connected. Scan for Wi-Fi networks.');
    } catch (err) {
      stopPolling();
      el.devices.textContent = '';
      if (err && err.name === 'NotFoundError') say('No camera chosen. Make sure the camera is powered and in setup mode, then try again.', true);
      else say(`Bluetooth error: ${err && err.message ? err.message : err}`, true);
    } finally {
      busy = false;
      el.find.disabled = false;
      el.cancel.hidden = true;
    }
  }

  // 2/3. The camera scans Wi-Fi with its own radio and reports the list.
  async function scanWifi() {
    if (!session || busy) return;
    busy = true;
    el.scan.disabled = true;
    el.networks.textContent = '';
    say('Camera is scanning for Wi-Fi networks…');
    const { cmd, res } = session;
    const assembler = H.createListAssembler();
    let list = null;
    const onPush = (e) => { list = list || assembler.push(bytesOf(e.target.value)); };
    try {
      await res.startNotifications(); // subscribe BEFORE asking for the scan
      res.addEventListener('characteristicvaluechanged', onPush);
      let accepted = 0;
      for (const c of [H.CMD_SCAN, H.CMD_RADIO]) {
        try { await cmd.writeValueWithoutResponse(c); accepted += 1; } catch { /* try next */ }
        await sleep(250);
      }
      if (!accepted) throw new Error('The camera did not accept the scan request');
      // Race: pushed notifications vs. polling reads of the command characteristic.
      await sleep(350);
      for (let i = 0; i < 12 && !list; i++) {
        try { list = H.parseScanList(dec.decode(await cmd.readValue())); } catch { /* keep trying */ }
        if (!list) await sleep(1200);
      }
      if (!list || !list.length) throw new Error('The camera did not report any networks. Move it closer to the router and scan again, or type the network name.');
      for (const n of list) {
        const opt = document.createElement('option');
        opt.value = n.ssid;
        opt.textContent = `${n.ssid} (${n.strength}%)`;
        el.networks.append(opt);
      }
      el.ssid.value = list[0].ssid;
      say(`${list.length} networks found. Pick one and enter the password.`);
    } catch (err) {
      say(err.message, true);
    } finally {
      res.removeEventListener('characteristicvaluechanged', onPush);
      try { await res.stopNotifications(); } catch { /* ignore */ }
      busy = false;
      el.scan.disabled = false;
    }
  }

  const STAGES = ['Sending Wi-Fi details', 'Camera accepted', 'Looking for the camera on the network', 'Found'];
  function progress(index, failedText) {
    el.progress.textContent = '';
    STAGES.forEach((label, i) => {
      const li = document.createElement('li');
      li.textContent = `${i < index ? '✓' : i === index ? (failedText ? '✗' : '…') : '○'} ${label}`;
      el.progress.append(li);
    });
    if (failedText) { const li = document.createElement('li'); li.className = 'error'; li.textContent = failedText; el.progress.append(li); }
  }

  // 4. Send credentials, 5. wait, 6. find the camera by UDP discovery. Discovery is the verdict.
  async function sendCredentials() {
    if (!session || busy) return;
    const ssid = el.ssid.value.trim();
    if (!ssid) { say('Enter or pick a Wi-Fi name.', true); return; }
    busy = true;
    el.send.disabled = true;
    el.result.textContent = '';
    const { cmd, res, device, uid } = session;
    let acked = false;
    let dropped = false;
    const onAck = (e) => { if (H.parseAck(dec.decode(bytesOf(e.target.value)))) acked = true; };
    device.addEventListener('gattserverdisconnected', () => { dropped = true; });
    try {
      progress(0);
      try { await res.startNotifications(); res.addEventListener('characteristicvaluechanged', onAck); } catch { /* ack is optional */ }
      try { await cmd.startNotifications(); cmd.addEventListener('characteristicvaluechanged', onAck); } catch { /* indicate is optional */ }
      const payload = H.buildCredsPayload(ssid, el.pass.value);
      for (const part of H.chunk(payload)) {
        await cmd.writeValueWithoutResponse(part);
        await sleep(H.CHUNK_GAP_MS);
      }
      el.pass.value = ''; // never keep the password around
      progress(1);
      // Wait up to 15 s for an ack. No ack is NOT a failure: the camera drops Bluetooth as soon as it accepts.
      for (let t = 0; t < 150 && !acked && !dropped; t++) await sleep(100);
      await disconnect();
      progress(2);
      say('Camera is joining the Wi-Fi. This can take up to 90 seconds…');
      await sleep(4000);
      roundHandler = ({ round }) => say(`Looking for the camera on the network… (round ${round})`);
      const { device: found, cancelled } = await window.api.hds.find(uid, 90000);
      if (found) {
        progress(3);
        el.result.textContent = `Camera found: ${found.ip} (${found.uid})`;
        say('Done. The camera is on the Wi-Fi.');
        await window.api.settings.set('lastCameraIp', found.ip);
        await window.api.settings.set('lastCamera', { uid: found.uid, ip: found.ip, name: found.name || '' });
        document.dispatchEvent(new CustomEvent('camera-selected', { detail: { ip: found.ip } }));
      } else {
        progress(2, cancelled ? 'Cancelled.' : 'The camera took the details but has not answered on the network yet. Check the password was right, then search again from the "Find on network" panel.');
        say(cancelled ? 'Cancelled.' : 'Camera not found yet.', true);
      }
    } catch (err) {
      progress(0, `Failed: ${err.message}`);
      say(`Failed: ${err.message}`, true);
    } finally {
      roundHandler = null;
      res.removeEventListener('characteristicvaluechanged', onAck);
      busy = false;
      el.send.disabled = false;
    }
  }

  el.find.addEventListener('click', findCamera);
  el.cancel.addEventListener('click', () => { window.api.ble.cancel().catch(() => {}); });
  el.scan.addEventListener('click', scanWifi);
  el.networks.addEventListener('change', () => { el.ssid.value = el.networks.value; });
  el.send.addEventListener('click', sendCredentials);
})();
