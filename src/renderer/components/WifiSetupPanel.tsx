// Wi-Fi setup wizard for the HLINK camera.
// 1 find camera over Bluetooth -> 2 camera scans Wi-Fi -> 3 pick network + password
// -> 4 send credentials -> 5 camera joins Wi-Fi -> 6 find it on the network (UDP discovery)
// -> 7 set its time zone (required, cannot be skipped).
import { useEffect, useRef, useState } from 'react';
import type { BleDevice } from '../../shared/types';
import * as H from '../../shared/hlink';
import type { WifiNetwork } from '../../shared/hlink';
import { useCamera } from '../CameraContext';
import { onHdsRound } from '../lib/events';
import { TimezoneStep } from './TimezoneStep';

const dec = new TextDecoder();
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const bytesOf = (dv: DataView) => new Uint8Array(dv.buffer.slice(dv.byteOffset, dv.byteOffset + dv.byteLength));
const STAGES = ['Sending Wi-Fi details', 'Camera accepted', 'Looking for the camera on the network', 'Found', 'Time zone set (required)'];

interface Session {
  device: BluetoothDevice;
  uid: string;
  cmd: BluetoothRemoteGATTCharacteristic;
  res: BluetoothRemoteGATTCharacteristic;
}

type Notify = (e: Event) => void;
const valueOf = (e: Event) => (e.target as BluetoothRemoteGATTCharacteristic).value!;

export function WifiSetupPanel() {
  const camera = useCamera();
  const [devices, setDevices] = useState<BleDevice[]>([]);
  const [finding, setFinding] = useState(false);
  const [status, setStatus] = useState('');
  const [isError, setIsError] = useState(false);
  const [step2, setStep2] = useState(false);
  const [uidText, setUidText] = useState('');
  const [networks, setNetworks] = useState<WifiNetwork[]>([]);
  const [ssid, setSsid] = useState('');
  const [pass, setPass] = useState('');
  const [scanBusy, setScanBusy] = useState(false);
  const [sendBusy, setSendBusy] = useState(false);
  const [progress, setProgress] = useState<{ index: number; failed?: string } | null>(null);
  const [result, setResult] = useState('');
  const [needZone, setNeedZone] = useState<string | null>(null); // IP of the camera that still needs its time zone

  const session = useRef<Session | null>(null);
  const busy = useRef(false);
  const poll = useRef<ReturnType<typeof setInterval> | null>(null);
  const onRound = useRef<((info: { round: number }) => void) | null>(null);

  useEffect(() => {
    const off = onHdsRound((info) => onRound.current?.(info));
    return () => { off(); if (poll.current) clearInterval(poll.current); };
  }, []);

  const say = (text: string, error = false) => { setStatus(text); setIsError(error); };
  const stopPolling = () => { if (poll.current) clearInterval(poll.current); poll.current = null; };

  async function disconnect() {
    const s = session.current;
    if (s?.device.gatt?.connected) {
      try { s.device.gatt.disconnect(); } catch { /* ignore */ }
    }
  }

  // 1. Find the camera (Bluetooth name HLINK) and read its UID.
  async function findCamera() {
    if (busy.current) return;
    busy.current = true;
    setFinding(true);
    setStep2(false);
    setResult('');
    await disconnect();
    session.current = null;
    say('Looking for a camera named HLINK… (power-cycle the camera if none appears)');
    stopPolling();
    poll.current = setInterval(() => { window.api.ble.devices().then(setDevices).catch(() => {}); }, 500);
    try {
      if (!navigator.bluetooth) throw new Error('Web Bluetooth is not available in this window');
      const device = await navigator.bluetooth.requestDevice({
        filters: [{ name: H.ADVERT_NAME }],
        optionalServices: [H.UUID.service],
      });
      stopPolling();
      setDevices([]);
      say('Connected. Reading camera ID…');
      const server = await device.gatt!.connect();
      const svc = await server.getPrimaryService(H.UUID.service);
      const uidCh = await svc.getCharacteristic(H.UUID.uid);
      const cmd = await svc.getCharacteristic(H.UUID.command);
      const res = await svc.getCharacteristic(H.UUID.result);
      let uid = '';
      try { uid = H.uidFromRaw(dec.decode(await uidCh.readValue())); } catch { /* not fatal, fall back to first discovery reply */ }
      session.current = { device, uid, cmd, res };
      setUidText(uid ? `Camera ID: ${uid}` : 'Camera ID: (could not read)');
      setStep2(true);
      say('Camera connected. Scan for Wi-Fi networks.');
    } catch (err) {
      stopPolling();
      setDevices([]);
      const e = err as Error;
      if (e && e.name === 'NotFoundError') say('No camera chosen. Make sure the camera is powered and in setup mode, then try again.', true);
      else say(`Bluetooth error: ${e && e.message ? e.message : e}`, true);
    } finally {
      busy.current = false;
      setFinding(false);
    }
  }

  // 2/3. The camera scans Wi-Fi with its own radio and reports the list.
  async function scanWifi() {
    const s = session.current;
    if (!s || busy.current) return;
    busy.current = true;
    setScanBusy(true);
    setNetworks([]);
    say('Camera is scanning for Wi-Fi networks…');
    const { cmd, res } = s;
    const assembler = H.createListAssembler();
    let list: WifiNetwork[] | null = null;
    const onPush: Notify = (e) => { list = list || assembler.push(bytesOf(valueOf(e))); };
    try {
      await res.startNotifications(); // subscribe BEFORE asking for the scan
      res.addEventListener('characteristicvaluechanged', onPush);
      let accepted = 0;
      for (const c of [H.CMD_SCAN, H.CMD_RADIO]) {
        try { await cmd.writeValueWithoutResponse(c as BufferSource); accepted += 1; } catch { /* try next */ }
        await sleep(250);
      }
      if (!accepted) throw new Error('The camera did not accept the scan request');
      // Race: pushed notifications vs. polling reads of the command characteristic.
      await sleep(350);
      for (let i = 0; i < 12 && !list; i++) {
        try { list = H.parseScanList(dec.decode(await cmd.readValue())); } catch { /* keep trying */ }
        if (!list) await sleep(1200);
      }
      const found = list as WifiNetwork[] | null;
      if (!found || !found.length) throw new Error('The camera did not report any networks. Move it closer to the router and scan again, or type the network name.');
      setNetworks(found);
      setSsid(found[0].ssid);
      say(`${found.length} networks found. Pick one and enter the password.`);
    } catch (err) {
      say((err as Error).message, true);
    } finally {
      res.removeEventListener('characteristicvaluechanged', onPush);
      try { await res.stopNotifications(); } catch { /* ignore */ }
      busy.current = false;
      setScanBusy(false);
    }
  }

  // 4. Send credentials, 5. wait, 6. find the camera by UDP discovery. Discovery is the verdict.
  async function sendCredentials() {
    const s = session.current;
    if (!s || busy.current) return;
    const name = ssid.trim();
    if (!name) { say('Enter or pick a Wi-Fi name.', true); return; }
    busy.current = true;
    setSendBusy(true);
    setResult('');
    setNeedZone(null);
    const { cmd, res, device, uid } = s;
    let acked = false;
    let dropped = false;
    const onAck: Notify = (e) => { if (H.parseAck(dec.decode(bytesOf(valueOf(e))))) acked = true; };
    device.addEventListener('gattserverdisconnected', () => { dropped = true; });
    try {
      setProgress({ index: 0 });
      try { await res.startNotifications(); res.addEventListener('characteristicvaluechanged', onAck); } catch { /* ack is optional */ }
      try { await cmd.startNotifications(); cmd.addEventListener('characteristicvaluechanged', onAck); } catch { /* indicate is optional */ }
      const payload = H.buildCredsPayload(name, pass);
      for (const part of H.chunk(payload)) {
        await cmd.writeValueWithoutResponse(part as BufferSource);
        await sleep(H.CHUNK_GAP_MS);
      }
      setPass(''); // never keep the password around
      setProgress({ index: 1 });
      // Wait up to 15 s for an ack. No ack is NOT a failure: the camera drops Bluetooth as soon as it accepts.
      for (let t = 0; t < 150 && !acked && !dropped; t++) await sleep(100);
      await disconnect();
      setProgress({ index: 2 });
      say('Camera is joining the Wi-Fi. This can take up to 90 seconds…');
      await sleep(4000);
      onRound.current = ({ round }) => say(`Looking for the camera on the network… (round ${round})`);
      const { device: found, cancelled } = await window.api.hds.find(uid, 90000);
      if (found) {
        setProgress({ index: 4 });
        setResult(`Camera found: ${found.ip} (${found.uid}${found.mac ? `, MAC ${found.mac}` : ''})`);
        say('The camera is on the Wi-Fi. One required step is left: set its time zone.');
        await camera.select({ uid: found.uid, ip: found.ip, name: found.name, mac: found.mac });
        setNeedZone(found.ip);
      } else {
        setProgress({ index: 2, failed: cancelled ? 'Cancelled.' : 'The camera took the details but has not answered on the network yet. Check the password was right, then search again from the "Find on network" panel.' });
        say(cancelled ? 'Cancelled.' : 'Camera not found yet.', true);
      }
    } catch (err) {
      const msg = (err as Error).message;
      setProgress({ index: 0, failed: `Failed: ${msg}` });
      say(`Failed: ${msg}`, true);
    } finally {
      onRound.current = null;
      res.removeEventListener('characteristicvaluechanged', onAck);
      busy.current = false;
      setSendBusy(false);
    }
  }

  return (
    <section id="panel-wifi">
      <h2>2. Wi-Fi setup</h2>
      <p className="muted">Camera must be powered and in setup mode (advertising as HLINK).</p>
      <div className="row">
        <button id="wf-find" disabled={finding} onClick={findCamera}>Find camera (Bluetooth)</button>
        {finding && <button id="wf-cancel" onClick={() => { window.api.ble.cancel().catch(() => {}); }}>Cancel</button>}
      </div>
      <ul id="wf-devices" className="list">
        {devices.map((d) => (
          <li key={d.deviceId}>
            <span>{`${d.deviceName || '(unnamed)'} · ${d.deviceId.slice(0, 8)}`}</span>
            <button onClick={() => { say('Connecting…'); window.api.ble.choose(d.deviceId).catch((e: Error) => say(`error: ${e.message}`, true)); }}>Connect</button>
          </li>
        ))}
      </ul>
      {step2 && (
        <div id="wf-step2">
          <p id="wf-uid" className="muted">{uidText}</p>
          <div className="row"><button id="wf-scan" disabled={scanBusy} onClick={scanWifi}>Scan Wi-Fi networks</button></div>
          <div className="row">
            <select id="wf-networks" value={networks.some((n) => n.ssid === ssid) ? ssid : ''} onChange={(e) => setSsid(e.target.value)}>
              {networks.map((n) => <option key={n.ssid} value={n.ssid}>{`${n.ssid} (${n.strength}%)`}</option>)}
            </select>
          </div>
          <div className="row"><input id="wf-ssid" placeholder="Wi-Fi name (2.4 GHz)" autoComplete="off" value={ssid} onChange={(e) => setSsid(e.target.value)} /></div>
          <div className="row"><input id="wf-pass" type="password" placeholder="Wi-Fi password" autoComplete="off" value={pass} onChange={(e) => setPass(e.target.value)} /></div>
          <div className="row"><button id="wf-send" disabled={sendBusy} onClick={sendCredentials}>Send to camera</button></div>
          <ul id="wf-progress" className="list">
            {progress && STAGES.map((label, i) => (
              <li key={label}>{`${i < progress.index ? '✓' : i === progress.index ? (progress.failed ? '✗' : '…') : '○'} ${label}`}</li>
            ))}
            {progress?.failed && <li className="error">{progress.failed}</li>}
          </ul>
          <p id="wf-result">{result}</p>
          {needZone && <TimezoneStep ip={needZone} onDone={() => { setNeedZone(null); setProgress({ index: 5 }); say('Setup complete: Wi-Fi and time zone are set.'); }} />}
        </div>
      )}
      <p id="wf-status" className={`muted${isError ? ' error' : ''}`} role="status">{status}</p>
    </section>
  );
}
