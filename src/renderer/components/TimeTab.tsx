// Time tab: the camera's time zone, daylight saving, internet time (NTP), and its clock.
import { useEffect, useRef, useState } from 'react';
import type { TimeSettings } from '../../shared/types';
import { TIMEZONES, timezoneLabel } from '../../shared/timezones';
import { useCamera } from '../CameraContext';
import { CameraLogin } from './CameraLogin';

export function TimeTab() {
  const { selected } = useCamera();
  const [settings, setSettings] = useState<TimeSettings | null>(null);
  const [clock, setClock] = useState('');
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
    setSettings(null);
    setClock('');
  }, [selected?.ip]);

  async function load(keepStatus = false): Promise<void> {
    setBusy(true);
    if (!keepStatus) say('Reading the time settings from the camera…');
    const r = await window.api.camera.getTime();
    setBusy(false);
    if (!r.ok) {
      say(r.error, true);
      setSettings(null);
      setNeedsLogin(r.error.includes('(401)'));
      return;
    }
    setNeedsLogin(false);
    setSettings(r.value.settings);
    setClock(r.value.clock);
    setIp(r.value.ip);
    if (!keepStatus) say('Loaded. Change values and click Apply.');
  }

  async function write(fromComputer: boolean) {
    if (!settings) return;
    setBusy(true);
    say(fromComputer ? "Setting the camera's clock from this computer…" : 'Writing the time settings to the camera…');
    const r = await window.api.camera.setTime({ settings, fromComputer });
    setBusy(false);
    if (!r.ok) { say(`Not applied: ${r.error}`, true); return; }
    say('Applied. Reading back from the camera to confirm…');
    await load(true);
    say(fromComputer ? "The camera's clock is now set from this computer." : 'Applied and confirmed from the camera.');
  }

  const set = (patch: Partial<TimeSettings>) => settings && setSettings({ ...settings, ...patch });
  const unknownZone = settings && !TIMEZONES.some(([v]) => v === settings.timezone);

  return (
    <div id="cs-time">
      <div className="row">
        <button id="time-load" disabled={busy} onClick={() => { load().catch(() => {}); }}>Load from camera</button>
        <span className="muted">{settings ? `Camera ${ip}${clock ? ` · its clock says ${clock}` : ''}` : ''}</span>
      </div>
      {needsLogin && <CameraLogin onSaved={() => { load().catch(() => {}); }} />}
      {settings && (
        <div className="tab-form">
          <label className="toggle">
            <span>Time zone</span>
            <select id="time-zone" value={settings.timezone} onChange={(e) => set({ timezone: e.target.value })}>
              {unknownZone && <option value={settings.timezone}>{settings.timezone || '(not set)'}</option>}
              {TIMEZONES.map((z) => <option key={z[0]} value={z[0]}>{timezoneLabel(z)}</option>)}
            </select>
            <small className="hint">The time on the picture and in the camera follows this. For India choose (UTC+05:30) Asia/Calcutta.</small>
          </label>
          <label className="toggle">
            <span><input id="time-dst" type="checkbox" checked={settings.dst} onChange={(e) => set({ dst: e.target.checked })} /> Daylight saving</span>
            <small className="hint">Moves the clock one hour in summer. India does not use it, so leave it off.</small>
          </label>
          <label className="toggle">
            <span><input id="time-ntp" type="checkbox" checked={settings.ntpEnabled} onChange={(e) => set({ ntpEnabled: e.target.checked })} /> Get the time from the internet</span>
            <small className="hint">Needs the camera to reach the internet. In a classroom with no internet, leave it off and use &quot;Set from this computer&quot;.</small>
          </label>
          <label className="toggle">
            <span>Internet time server</span>
            <input id="time-server" value={settings.ntpServer} disabled={!settings.ntpEnabled} maxLength={45} onChange={(e) => set({ ntpServer: e.target.value })} />
          </label>
          <label className="toggle">
            <span>Check every (hours)</span>
            <input id="time-interval" type="number" min={1} max={24} value={settings.ntpIntervalHours} disabled={!settings.ntpEnabled} onChange={(e) => set({ ntpIntervalHours: Number(e.target.value) })} />
          </label>
          <div className="row">
            <button id="time-undo" disabled={busy} onClick={() => { load().catch(() => {}); }}>Undo changes</button>
            <button id="time-computer" disabled={busy} title="Turns internet time off and sets the camera's clock to this computer's clock, shown in the chosen time zone" onClick={() => { write(true).catch((e: Error) => say(`Not applied: ${e.message}`, true)); }}>Set from this computer</button>
            <button id="time-apply" disabled={busy} onClick={() => { write(false).catch((e: Error) => say(`Not applied: ${e.message}`, true)); }}>Apply to camera</button>
          </div>
        </div>
      )}
      <p id="time-status" className={`muted${isError ? ' error' : ''}`} role="status">{status}</p>
    </div>
  );
}
