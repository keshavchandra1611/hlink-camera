import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useCamera } from '../CameraContext';
import { onStreamStatus } from '../lib/events';
import * as Player from '../lib/player';

export function LiveVideoTab() {
  const { selected } = useCamera();
  const ip = selected?.ip ?? null;
  const video = useRef<HTMLVideoElement>(null);
  const [running, setRunning] = useState(false);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [status, setStatus] = useState('');
  const [isError, setIsError] = useState(false);
  const [user, setUser] = useState('');
  const [pass, setPass] = useState('');

  const say = (text: string, error = false) => { setStatus(text); setIsError(error); };

  // The selected camera changed or was removed: the old live view no longer applies.
  const lastIp = useRef(ip);
  useEffect(() => {
    if (lastIp.current === ip) return;
    lastIp.current = ip;
    Player.stop();
    window.api.stream.stop().catch(() => {});
    setRunning(false);
    setNeedsLogin(false);
    say('');
  }, [ip]);

  useEffect(() => onStreamStatus((ev) => {
    if (ev.port && ev.token) {
      if (video.current) Player.play({ video: video.current, port: ev.port, token: ev.token, onStatus: (s) => say(s, s.startsWith('error')) });
      return;
    }
    switch (ev.state) {
      case 'auth-required':
        Player.stop();
        setNeedsLogin(true);
        setRunning(false);
        say('This camera needs a username and password.', true);
        break;
      case 'reconnecting':
        say('reconnecting');
        break;
      case 'error':
        Player.stop();
        setRunning(false);
        say(`error: ${ev.message || 'unknown'}`, true);
        break;
      case 'live':
        break; // the player reports live once video data actually arrives
      default:
        say(ev.message || ev.state);
    }
  }), []);

  useEffect(() => () => { Player.stop(); }, []);

  async function start() {
    if (!ip) { say('Select a camera in the discovery panel first.', true); return; }
    setRunning(true);
    setNeedsLogin(false);
    say('connecting');
    try {
      await window.api.stream.start(ip);
    } catch (err) {
      say(`error: ${(err as Error).message}`, true);
      setRunning(false);
    }
  }

  function stop() {
    Player.stop();
    window.api.stream.stop().catch(() => {});
    setRunning(false);
    setNeedsLogin(false);
    say('');
  }

  // Full screen for the video. Esc leaves it. Needs a click (a user gesture) to start.
  function fullscreen() {
    const v = video.current;
    if (!v) return;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else v.requestFullscreen().catch((err: Error) => say(`Could not go full screen: ${err.message}`, true));
  }

  async function saveLogin(e: FormEvent) {
    e.preventDefault();
    try {
      await window.api.settings.setCredentials(user, pass);
      setPass('');
      await start();
    } catch (err) {
      say(`error: ${(err as Error).message}`, true);
    }
  }

  return (
    <div className="live-body">
      <div className="row">
        <button id="live-start" disabled={running} onClick={start}>Start</button>
        <button id="live-stop" disabled={!running} onClick={stop}>Stop</button>
        <button id="live-full" onClick={fullscreen} title="Show the video full screen (Esc to leave, or double-click the video)">Full screen</button>
        <span id="live-camera" className="muted">{ip ? `Camera: ${ip}` : 'No camera selected'}</span>
      </div>
      {needsLogin && (
        <form id="live-auth" className="row" onSubmit={saveLogin}>
          <input placeholder="Username" autoComplete="off" value={user} onChange={(e) => setUser(e.target.value)} />
          <input type="password" placeholder="Password" autoComplete="off" value={pass} onChange={(e) => setPass(e.target.value)} />
          <button type="submit">Save and retry</button>
        </form>
      )}
      <video id="live-video" ref={video} muted autoPlay playsInline onDoubleClick={fullscreen} />
      <p id="live-status" className={`muted${isError ? ' error' : ''}`} role="status">{status}</p>
    </div>
  );
}
