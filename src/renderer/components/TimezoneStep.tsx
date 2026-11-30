// The required last step of Wi-Fi setup: set the camera's time zone (and its clock) once it is on the network.
// There is no skip: setup is not finished until this succeeds.
import { useState } from 'react';
import { TIMEZONES, suggestTimezone, timezoneLabel } from '../../shared/timezones';
import { CameraLogin } from './CameraLogin';

export function TimezoneStep({ ip, onDone }: { ip: string; onDone: (zone: string) => void }) {
  const [zone, setZone] = useState(() => suggestTimezone(-new Date().getTimezoneOffset(), Intl.DateTimeFormat().resolvedOptions().timeZone));
  const [dst, setDst] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('Required: choose the time zone for this camera.');
  const [isError, setIsError] = useState(false);
  const [needsLogin, setNeedsLogin] = useState(false);

  const say = (text: string, error = false) => { setStatus(text); setIsError(error); };

  async function apply() {
    setBusy(true);
    setNeedsLogin(false);
    say("Setting the time zone and the camera's clock…");
    const r = await window.api.camera.setTime({
      settings: { timezone: zone, dst, ntpEnabled: false, ntpServer: 'pool.ntp.org', ntpIntervalHours: 6 },
      fromComputer: true, // the camera has no internet in a classroom, so its clock comes from this computer
      ip,
    });
    if (!r.ok) {
      setBusy(false);
      setNeedsLogin(r.error.includes('(401)'));
      say(`Not set: ${r.error}`, true);
      return;
    }
    // Read it back. If the camera answers with a different zone it did not keep it. If it cannot be read, the write itself was accepted.
    const back = await window.api.camera.getTime(ip);
    setBusy(false);
    if (back.ok && back.value.settings.timezone && back.value.settings.timezone !== zone) {
      say(`The camera says its time zone is ${back.value.settings.timezone}, not ${zone}. Try again.`, true);
      return;
    }
    say(back.ok ? `Time zone set to ${zone}. The camera's clock now says ${back.value.clock || 'the right time'}.` : `Time zone sent (${zone}); the camera did not answer the check.`);
    onDone(zone);
  }

  return (
    <div id="wf-tz" className="found">
      <strong>Last step: time zone (required)</strong>
      <div className="tab-form">
        <label className="toggle">
          <select id="tz-zone" value={zone} disabled={busy} onChange={(e) => setZone(e.target.value)}>
            {TIMEZONES.map((z) => <option key={z[0]} value={z[0]}>{timezoneLabel(z)}</option>)}
          </select>
          <small className="hint">Chosen from this computer&apos;s zone. For India it is (UTC+05:30) Asia/Calcutta.</small>
        </label>
        <label className="toggle">
          <span><input id="tz-dst" type="checkbox" checked={dst} disabled={busy} onChange={(e) => setDst(e.target.checked)} /> Daylight saving</span>
        </label>
        <div className="row"><button id="tz-apply" disabled={busy} onClick={() => { apply().catch((e: Error) => { setBusy(false); say(`Not set: ${e.message}`, true); }); }}>Set time zone and clock</button></div>
        {needsLogin && <CameraLogin onSaved={() => { apply().catch(() => {}); }} />}
        <p id="tz-status" className={`muted${isError ? ' error' : ''}`} role="status">{status}</p>
      </div>
    </div>
  );
}
