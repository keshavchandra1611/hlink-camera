// Detection tab: the camera recognises people (or cars) and draws a box around them.
import { useEffect, useRef, useState } from 'react';
import type { DetectionSettings } from '../../shared/types';
import { useCamera } from '../CameraContext';
import { CameraLogin } from './CameraLogin';

export function DetectionTab() {
  const { selected } = useCamera();
  const [det, setDet] = useState<DetectionSettings | null>(null);
  const [ip, setIp] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [isError, setIsError] = useState(false);
  const [needsLogin, setNeedsLogin] = useState(false);

  const say = (text: string, error = false) => { setStatus(text); setIsError(error); };

  const lastIp = useRef(selected?.ip ?? null);
  useEffect(() => {
    const now = selected?.ip ?? null;
    if (lastIp.current === now) return;
    lastIp.current = now;
    setDet(null);
  }, [selected?.ip]);

  async function load(keepStatus = false): Promise<void> {
    setBusy(true);
    if (!keepStatus) say('Reading the detection settings from the camera…');
    const r = await window.api.camera.getDetection();
    setBusy(false);
    if (!r.ok) {
      say(r.error, true);
      setDet(null);
      setNeedsLogin(r.error.includes('(401)'));
      return;
    }
    setNeedsLogin(false);
    setDet(r.value.detection);
    setIp(r.value.ip);
    if (!keepStatus) say('Loaded. Change values and click Apply.');
  }

  async function apply() {
    if (!det) return;
    setBusy(true);
    say('Writing the detection settings to the camera…');
    const r = await window.api.camera.setDetection(det);
    setBusy(false);
    if (!r.ok) { say(`Not applied: ${r.error}`, true); return; }
    say('Applied. Reading back from the camera to confirm…');
    await load(true);
    say('Applied and confirmed from the camera.');
  }

  const set = (patch: Partial<DetectionSettings>) => det && setDet({ ...det, ...patch });

  return (
    <div id="cs-detect">
      <p className="muted">The camera has no motor, so it cannot turn to follow someone. It can recognise a person (or a car) and draw a box around them in the video.</p>
      <div className="row">
        <button id="det-load" disabled={busy} onClick={() => { load().catch(() => {}); }}>Load from camera</button>
        <span className="muted">{det ? `Camera ${ip}` : ''}</span>
      </div>
      {needsLogin && <CameraLogin onSaved={() => { load().catch(() => {}); }} />}
      {det && (
        <div className="tab-form">
          <label className="toggle">
            <span><input id="det-enabled" type="checkbox" checked={det.enabled} onChange={(e) => set({ enabled: e.target.checked })} /> Detection on</span>
            <small className="hint">Turns person (or car) recognition on or off.</small>
          </label>
          <label className="toggle">
            <span>Detect</span>
            <select id="det-type" value={det.type} disabled={!det.enabled} onChange={(e) => set({ type: e.target.value as 'human' | 'car' })}>
              <option value="human">Person</option>
              <option value="car">Car</option>
            </select>
            <small className="hint">For a classroom choose Person.</small>
          </label>
          <label className="toggle">
            <span><input id="det-box" type="checkbox" checked={det.showBox} disabled={!det.enabled} onChange={(e) => set({ showBox: e.target.checked })} /> Draw a box on the video</span>
            <small className="hint">Shows a frame around what the camera recognises. It is part of the picture, so it also appears in the live view.</small>
          </label>
          <label className="slider">
            <span className="slider-head">Detection threshold<output>{det.sensitivity}</output></span>
            <input id="det-threshold" type="range" min={1} max={100} step={1} value={det.sensitivity} disabled={!det.enabled} onChange={(e) => set({ sensitivity: Number(e.target.value) })} />
            <small className="hint">1 to 100. This is the camera&apos;s own threshold; it starts at 34. If it misses people or boxes things that are not people, try a few steps either way.</small>
          </label>
          <div className="row">
            <button id="det-undo" disabled={busy} onClick={() => { load().catch(() => {}); }}>Undo changes</button>
            <button id="det-apply" disabled={busy} onClick={() => { apply().catch((e: Error) => say(`Not applied: ${e.message}`, true)); }}>Apply to camera</button>
          </div>
        </div>
      )}
      <p id="det-status" className={`muted${isError ? ' error' : ''}`} role="status">{status}</p>
    </div>
  );
}
