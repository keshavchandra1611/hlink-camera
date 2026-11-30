// Grid tab: one tile per camera with its latest picture, refreshed every 3 seconds.
// The pictures are kept for this session only (in memory). Click a tile to see it large.
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { useCamera } from '../CameraContext';
import { CameraLogin } from './CameraLogin';
import { SNAPSHOT_INTERVAL_MS, drawPicture, formatStamp } from '../lib/snapshot';
import { createScheduler } from '../lib/gridScheduler';
import { SessionStore, type TileState } from '../lib/session';
import { byIp, isIdentifiedCamera } from '../lib/cameras';

const TILE_WIDTH = 480; // tiles hold a shrunken copy; the full-size picture is kept once, for the large view

// One store for the whole session. It lives in memory only, so it is gone when the app closes.
const store = new SessionStore();

const Tile = memo(function Tile({ ip, label, onOpen }: { ip: string; label: string; onOpen: (ip: string) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawn = useRef(0);
  const [state, setState] = useState<TileState | undefined>(store.get(ip));

  useEffect(() => {
    const sync = () => {
      const st = store.get(ip);
      setState(st ? { ...st } : undefined);
      const pic = st?.picture;
      if (!pic) { drawn.current = 0; return; }
      if (pic.count !== drawn.current && canvas.current) {
        drawn.current = pic.count;
        drawPicture(canvas.current, pic.blob, { maxWidth: TILE_WIDTH }).catch(() => {});
      }
    };
    sync();
    return store.subscribe(ip, sync);
  }, [ip]);

  const pic = state?.picture;
  return (
    <figure className="tile" onClick={() => pic && onOpen(ip)} title={pic ? 'Click to enlarge' : undefined}>
      <div className="tile-frame">
        <canvas ref={canvas} hidden={!pic} />
        {!pic && <span className="muted tile-wait">{state?.error ? 'no picture yet' : 'waiting…'}</span>}
      </div>
      <figcaption>
        <span className="tile-ip">{ip}</span>
        {label && <span className="muted"> {label}</span>}
        <br />
        {state?.error ? <span className="error">{state.error}</span> : pic ? <span className="muted">{formatStamp(pic.capturedAt)}</span> : null}
      </figcaption>
    </figure>
  );
});

function Enlarged({ ip, onClose }: { ip: string; onClose: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [at, setAt] = useState('');
  useEffect(() => {
    const draw = () => {
      const pic = store.get(ip)?.picture;
      if (pic && canvas.current) {
        drawPicture(canvas.current, pic.blob).catch(() => {});
        setAt(formatStamp(pic.capturedAt));
      }
    };
    draw();
    const off = store.subscribe(ip, draw);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => { off(); window.removeEventListener('keydown', onKey); };
  }, [ip, onClose]);
  return (
    <div id="grid-modal" className="modal" onClick={onClose}>
      <div className="modal-bar"><span>{ip}</span><span>{at}</span><span className="muted">Click anywhere or press Esc to close</span></div>
      <canvas ref={canvas} />
    </div>
  );
}

export function GridTab() {
  const { found, selected } = useCamera();
  const [running, setRunning] = useState(false);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const [error, setError] = useState('');

  // Full screen for the whole grid (the large view still works inside it). Esc leaves it.
  function fullscreen() {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else root.current?.requestFullscreen().catch((err: Error) => setError(`Could not go full screen: ${err.message}`));
  }

  // Every identified camera that Discover found, plus the selected one.
  const cameras = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of found) if (isIdentifiedCamera(c)) m.set(c.ip, c.name || '');
    if (selected && !m.has(selected.ip)) m.set(selected.ip, selected.name || '');
    return m;
  }, [found, selected]);
  const ips = useMemo(() => [...cameras.keys()].sort(byIp), [cameras]);

  const [summary, setSummary] = useState(() => store.summary(ips));
  useEffect(() => {
    const refresh = () => setSummary(store.summary(ips));
    refresh();
    const t = window.setInterval(refresh, 500);
    return () => window.clearInterval(t);
  }, [ips]);

  // The picture loop. Changing the list of cameras while it runs restarts it with the new list.
  useEffect(() => {
    if (!running) return;
    const scheduler = createScheduler({
      intervalMs: SNAPSHOT_INTERVAL_MS,
      run: async (ip) => {
        const r = await window.api.camera.snapshot(ip);
        if (!r.ok) {
          store.setError(ip, r.error);
          if (r.error.includes('(401)')) { setNeedsLogin(true); setRunning(false); } // one login for all: stop and ask
          throw new Error(r.error);
        }
        store.setPicture(ip, new Blob([r.value.jpeg as unknown as BlobPart], { type: 'image/jpeg' }), r.value.capturedAt);
      },
    });
    scheduler.start(ips);
    return () => scheduler.stop();
  }, [running, ips]);

  const start = () => { setNeedsLogin(false); setRunning(true); };

  return (
    <div className="live-body" ref={root}>
      <div className="row">
        <button id="grid-start" disabled={running || ips.length === 0} onClick={start}>Start capturing all</button>
        <button id="grid-stop" disabled={!running} onClick={() => setRunning(false)}>Stop</button>
        <button id="grid-clear" onClick={() => store.clear()} title="Throw away this session's pictures">Clear session</button>
        <button id="grid-full" onClick={fullscreen} title="Show all tiles full screen (Esc to leave)">Full screen</button>
        <span id="grid-count" className="muted">
          {ips.length ? `${ips.length} cameras · ${summary.answering} answering · ${summary.pictures} pictures` : 'No cameras yet. Click Discover first.'}
        </span>
      </div>
      {needsLogin && <CameraLogin onSaved={start} />}
      <div id="grid-tiles" className="tiles">
        {ips.map((ip) => <Tile key={ip} ip={ip} label={cameras.get(ip) ?? ''} onOpen={setOpen} />)}
      </div>
      <p className={`muted${error ? ' error' : ''}`} role="status">{error || 'Pictures are kept in memory for this session only and are deleted when you close the app.'}</p>
      {open && <Enlarged ip={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
