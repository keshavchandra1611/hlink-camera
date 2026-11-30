import { useEffect, useRef, useState } from 'react';
import type { BleDevice } from '../../shared/types';
import { exploreDevice, formatDump } from '../lib/bleExplorer';

const CAMERA_NAME = /hlink|ssau|480318/i;

function DeviceRow({ device, isCam, onConnect }: { device: BleDevice; isCam: boolean; onConnect: (id: string) => void }) {
  return (
    <li className={isCam ? 'camera-match' : undefined}>
      <span>{`${isCam ? '★ ' : ''}${device.deviceName || '(unnamed)'} · ${device.deviceId.slice(0, 8)}`}</span>
      <button onClick={() => onConnect(device.deviceId)}>Connect</button>
    </li>
  );
}

export function BluetoothPanel() {
  const [devices, setDevices] = useState<BleDevice[]>([]);
  const [showUnnamed, setShowUnnamed] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [status, setStatus] = useState('');
  const [isError, setIsError] = useState(false);
  const [dump, setDump] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const camIds = useRef(new Set<string>()); // once a device has matched the camera name it stays pinned to the top

  useEffect(() => () => { if (timer.current) clearInterval(timer.current); }, []);

  const say = (text: string, error = false) => { setStatus(text); setIsError(error); };

  function onDevices(list: BleDevice[]) {
    for (const d of list) if (CAMERA_NAME.test(d.deviceName || '')) camIds.current.add(d.deviceId);
    setDevices(list);
  }

  async function scan() {
    setScanning(true);
    setDump(null);
    say('Scanning…');
    timer.current = setInterval(() => { window.api.ble.devices().then(onDevices).catch(() => {}); }, 500);
    try {
      const info = await exploreDevice();
      setDump(formatDump(info));
      say(`Connected to ${info.name}: ${info.services.length} services`);
    } catch (err) {
      const e = err as Error;
      if (e.name === 'NotFoundError') say('No device chosen (cancelled or none found).', true);
      else if (e.name === 'SecurityError') say(`Bluetooth permission denied: ${e.message}`, true);
      else say(`error: ${e.message ?? e}`, true);
    } finally {
      if (timer.current) clearInterval(timer.current);
      timer.current = null;
      setDevices([]);
      setScanning(false);
    }
  }

  function connect(id: string) {
    say('Connecting…');
    window.api.ble.choose(id).catch((e: Error) => say(`error: ${e.message}`, true));
  }

  const isCam = (d: BleDevice) => camIds.current.has(d.deviceId);
  const cams = devices.filter(isCam);
  const others = devices.filter((d) => !isCam(d) && (showUnnamed || d.deviceName));
  const summary = scanning && devices.length
    ? `${cams.length} camera, ${others.length} other devices shown of ${devices.length} found`
    : status;

  return (
    <section id="panel-ble">
      <h2>1. Bluetooth</h2>
      <p className="muted">Scan and connect to the camera.</p>
      {cams.length > 0 && (
        <div id="ble-found" className="found">
          <strong>{cams.length === 1 ? 'Camera found' : `${cams.length} cameras found`}</strong>
          <ul className="list">
            {cams.map((d) => <DeviceRow key={d.deviceId} device={d} isCam onConnect={connect} />)}
          </ul>
        </div>
      )}
      <div className="row">
        <button id="ble-scan" disabled={scanning} onClick={scan}>Scan</button>
        {scanning && <button id="ble-cancel" onClick={() => { window.api.ble.cancel().catch(() => {}); }}>Cancel</button>}
      </div>
      <label className="muted">
        <input type="checkbox" checked={showUnnamed} onChange={(e) => setShowUnnamed(e.target.checked)} /> Show unnamed devices
      </label>
      <ul id="ble-devices" className="list">
        {others.map((d) => <DeviceRow key={d.deviceId} device={d} isCam={false} onConnect={connect} />)}
      </ul>
      <p id="ble-status" className={`muted${isError ? ' error' : ''}`} role="status">{summary}</p>
      {dump !== null && (
        <>
          <pre id="ble-dump" className="dump">{dump}</pre>
          <button
            id="ble-copy"
            onClick={() => { navigator.clipboard.writeText(dump).then(() => say('Copied.')).catch((e: Error) => say(`Copy failed: ${e.message}`, true)); }}
          >
            Copy
          </button>
        </>
      )}
    </section>
  );
}
