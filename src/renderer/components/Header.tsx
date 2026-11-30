import { useEffect, useState } from 'react';
import type { ThemeMode } from '../../shared/types';

const MODES: Array<{ mode: ThemeMode; label: string; title?: string }> = [
  { mode: 'system', label: 'System', title: 'Follow the system setting' },
  { mode: 'light', label: 'Light' },
  { mode: 'dark', label: 'Dark' },
];

function ThemeToggle() {
  const [mode, setMode] = useState<ThemeMode>('system');
  useEffect(() => { window.api.theme.get().then(setMode).catch(() => setMode('system')); }, []);
  return (
    <div id="theme-toggle" className="seg" role="group" aria-label="Theme">
      {MODES.map((m) => (
        <button
          key={m.mode}
          type="button"
          title={m.title}
          className={mode === m.mode ? 'active' : ''}
          onClick={() => { window.api.theme.set(m.mode).then(setMode).catch(() => {}); }}
        >
          {m.label}
        </button>
      ))}
    </div>
  );
}

function ClearButton() {
  const [busy, setBusy] = useState(false);
  async function clear() {
    if (!window.confirm('Forget the saved camera, its address, and the saved login? You will need to select the camera again.')) return;
    setBusy(true);
    try {
      await window.api.settings.clear();
      window.location.reload(); // every panel starts fresh
    } catch (err) {
      setBusy(false);
      window.alert(`Could not clear saved data: ${(err as Error).message}`);
    }
  }
  return (
    <button id="clear-memory" className="danger" disabled={busy} onClick={clear} title="Forget the saved camera, its address and the saved login">
      Clear saved data
    </button>
  );
}

export function Header() {
  const [status, setStatus] = useState('starting…');
  useEffect(() => {
    window.api.ping()
      .then((r) => setStatus(r === 'pong' ? 'ready' : 'unexpected reply'))
      .catch((err: Error) => setStatus(`error: ${err.message}`));
  }, []);
  return (
    <header>
      <h1>Desk Camera</h1>
      <span id="status">{status}</span>
      <ThemeToggle />
      <ClearButton />
    </header>
  );
}
