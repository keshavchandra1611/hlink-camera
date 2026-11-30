// Pictures tab: press Start and the app asks the camera for a still picture every 3 seconds,
// shows it as the camera sent it (the time it arrived is written below the picture), until Stop.
import { useEffect, useRef, useState } from 'react';
import { useCamera } from '../CameraContext';
import { CameraLogin } from './CameraLogin';
import { SNAPSHOT_INTERVAL_MS, drawPicture, formatStamp, nextDelay } from '../lib/snapshot';

export function SnapshotTab() {
  const { selected } = useCamera();
  const ip = selected?.ip ?? null;
  const canvas = useRef<HTMLCanvasElement>(null);
  const [running, setRunning] = useState(false);
  const [count, setCount] = useState(0);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [status, setStatus] = useState('');
  const [isError, setIsError] = useState(false);
  const [hasPicture, setHasPicture] = useState(false);

  const say = (text: string, error = false) => { setStatus(text); setIsError(error); };

  // The camera changed or was removed: stop, and drop the old picture.
  const lastIp = useRef(ip);
  useEffect(() => {
    if (lastIp.current === ip) return;
    lastIp.current = ip;
    setRunning(false);
    setNeedsLogin(false);
    setHasPicture(false);
    setCount(0);
    say('');
  }, [ip]);

  // The capture loop. A new request starts only after the last one finished, so slow replies never pile up.
  useEffect(() => {
    if (!running) return;
    let stopped = false;
    let timer: number | undefined;

    const tick = async () => {
      const startedAt = performance.now();
      const r = await window.api.camera.snapshot(ip ?? undefined);
      if (stopped) return;
      if (r.ok) {
        try {
          const stamp = formatStamp(r.value.capturedAt);
          if (canvas.current) await drawPicture(canvas.current, r.value.jpeg);
          if (stopped) return;
          setHasPicture(true);
          setCount((n) => n + 1);
          say(`Last picture ${stamp}. A new one every ${SNAPSHOT_INTERVAL_MS / 1000} seconds.`);
        } catch (err) {
          say(`Could not show the picture: ${(err as Error).message}`, true);
        }
      } else if (r.error.includes('(401)')) {
        setNeedsLogin(true);
        setRunning(false);
        say(r.error, true);
        return;
      } else {
        say(`${r.error} Trying again.`, true);
      }
      timer = window.setTimeout(() => { tick().catch(() => {}); }, nextDelay(startedAt, performance.now()));
    };

    tick().catch((err: Error) => say(err.message, true));
    return () => { stopped = true; if (timer) window.clearTimeout(timer); };
  }, [running, ip]);

  function start() {
    if (!ip) { say('Select a camera in the discovery panel first.', true); return; }
    setNeedsLogin(false);
    setCount(0);
    say('Asking the camera for a picture…');
    setRunning(true);
  }

  // Full screen for the picture. Esc leaves it, or double-click the picture.
  function fullscreen() {
    const c = canvas.current;
    if (!c) return;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else c.requestFullscreen().catch((err: Error) => say(`Could not go full screen: ${err.message}`, true));
  }

  function stop() {
    setRunning(false);
    say(count ? `Stopped after ${count} pictures. The last one stays on screen.` : '');
  }

  return (
    <div className="live-body">
      <div className="row">
        <button id="snap-start" disabled={running} onClick={start}>Start capturing</button>
        <button id="snap-stop" disabled={!running} onClick={stop}>Stop</button>
        <button id="snap-full" disabled={!hasPicture} onClick={fullscreen} title="Show the picture full screen (Esc to leave, or double-click the picture)">Full screen</button>
        <span id="snap-count" className="muted">{ip ? `Camera: ${ip}` : 'No camera selected'}{count ? ` · ${count} pictures` : ''}</span>
      </div>
      {needsLogin && <CameraLogin onSaved={start} />}
      <canvas id="snap-canvas" ref={canvas} hidden={!hasPicture} onDoubleClick={fullscreen} />
      <p id="snap-status" className={`muted${isError ? ' error' : ''}`} role="status">{status}</p>
    </div>
  );
}
