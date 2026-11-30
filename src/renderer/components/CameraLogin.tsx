import { useState, type FormEvent } from 'react';

/** Shown when the camera rejects the login (HTTP 401): saves the camera's username and password (encrypted). */
export function CameraLogin({ onSaved }: { onSaved: () => void }) {
  const [user, setUser] = useState('admin');
  const [pass, setPass] = useState('');
  const [error, setError] = useState('');

  async function save(e: FormEvent) {
    e.preventDefault();
    try {
      await window.api.settings.setCredentials(user, pass);
      setPass('');
      setError('');
      onSaved();
    } catch (err) {
      setError(`Could not save the login: ${(err as Error).message}`);
    }
  }

  return (
    <form className="cs-login" onSubmit={save}>
      <div className="row">
        <input placeholder="Camera username" autoComplete="off" value={user} onChange={(e) => setUser(e.target.value)} />
        <input type="password" placeholder="Camera password" autoComplete="off" value={pass} onChange={(e) => setPass(e.target.value)} />
        <button type="submit">Save and retry</button>
      </div>
      {error && <p className="muted error">{error}</p>}
    </form>
  );
}
