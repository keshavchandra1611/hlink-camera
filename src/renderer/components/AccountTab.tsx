// Account tab: change the camera's password. The app checks the new one works, then remembers it.
import { useState, type FormEvent } from 'react';
import { useCamera } from '../CameraContext';
import { CameraLogin } from './CameraLogin';

const RULE = '6 to 32 characters: letters, numbers and @ . _ - ! $ * ,';

export function AccountTab() {
  const { selected } = useCamera();
  const [pass, setPass] = useState('');
  const [again, setAgain] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [isError, setIsError] = useState(false);
  const [needsLogin, setNeedsLogin] = useState(false);

  const say = (text: string, error = false) => { setStatus(text); setIsError(error); };
  const problem = !/^[A-Za-z0-9@._!$*,-]{6,32}$/.test(pass) ? `Use ${RULE}.` : pass !== again ? 'The two passwords are not the same.' : '';

  function ask(e: FormEvent) {
    e.preventDefault();
    if (problem) { say(problem, true); return; }
    say('');
    setConfirming(true);
  }

  async function change() {
    setConfirming(false);
    setBusy(true);
    say('Changing the password and checking that the camera accepts it…');
    const r = await window.api.camera.setPassword(pass);
    setBusy(false);
    if (!r.ok) {
      setNeedsLogin(r.error.includes('(401)'));
      say(r.error, true);
      return;
    }
    setPass('');
    setAgain('');
    setNeedsLogin(false);
    say(`Done. The camera accepted the new password for "${r.value.user}", and this app will use it from now on. Other cameras keep their own passwords.`);
  }

  return (
    <div id="cs-account">
      <p className="muted">Changes the password of the login this app uses for the selected camera{selected ? ` (${selected.ip})` : ''}. The app tries the new password on the camera before it remembers it.</p>
      {needsLogin && <CameraLogin onSaved={() => say('Login saved. Try again.')} />}
      <form className="tab-form" onSubmit={ask}>
        <label className="toggle">
          <span>New password</span>
          <input id="acct-new" type="password" autoComplete="new-password" value={pass} onChange={(e) => { setPass(e.target.value); setConfirming(false); }} />
          <small className="hint">{RULE}. Other symbols are not allowed because some can be read wrongly by the camera.</small>
        </label>
        <label className="toggle">
          <span>New password again</span>
          <input id="acct-again" type="password" autoComplete="new-password" value={again} onChange={(e) => { setAgain(e.target.value); setConfirming(false); }} />
        </label>
        {!confirming ? (
          <div className="row"><button id="acct-change" type="submit" disabled={busy || !selected}>Change password…</button></div>
        ) : (
          <div className="found">
            <p>Change the password on {selected?.ip}? Anyone who knows the old one, including the camera&apos;s own phone app, will need the new one.</p>
            <div className="row">
              <button id="acct-cancel" type="button" onClick={() => setConfirming(false)}>Cancel</button>
              <button id="acct-confirm" type="button" onClick={() => { change().catch((e: Error) => say(e.message, true)); }}>Yes, change it</button>
            </div>
          </div>
        )}
      </form>
      <p id="acct-status" className={`muted${isError ? ' error' : ''}`} role="status">{status}</p>
    </div>
  );
}
