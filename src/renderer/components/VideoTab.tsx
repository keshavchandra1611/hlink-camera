// Video tab: loads the camera's video settings and writes them back on Apply.
import { useEffect, useRef, useState } from 'react';
import type { StreamEdit, VideoStream } from '../../shared/types';
import { useCamera } from '../CameraContext';
import { CameraLogin } from './CameraLogin';
import { label, valuesFor, type Kind } from '../lib/rating';

interface Form {
  ip: string;
  profiles: string[];
  profile: number;
  s1: VideoStream;
  s2: VideoStream;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function Choice(props: { text: string; hint: string; kind: Kind; value: number; onChange: (v: number) => void; id: string }) {
  return (
    <label>
      {props.text}
      <select id={props.id} value={props.value} onChange={(e) => props.onChange(Number(e.target.value))}>
        {valuesFor(props.kind, props.value).map((v) => <option key={v} value={v}>{label(props.kind, v)}</option>)}
      </select>
      <small className="hint">{props.hint}</small>
    </label>
  );
}

const HINTS = {
  bps: 'Data per second. Higher = sharper handwriting but more Wi-Fi. Main: 3000+ for notebooks.',
  fps: 'Frames per second. 20 is smooth; lower saves Wi-Fi. A still notebook is fine at 10.',
  gop: 'Frames between full pictures. Smaller = video starts faster when you join (20 ≈ 1 s). 160 ≈ 8 s wait.',
  grade: 'Picture detail. 1 is the best quality and uses the most data.',
  mode: 'VBR: bit rate adapts to the scene (best quality). CBR: fixed rate (steady Wi-Fi use).',
};

function StreamFields({ n, s, onChange }: { n: 1 | 2; s: VideoStream; onChange: (next: VideoStream) => void }) {
  const set = (patch: Partial<VideoStream>) => onChange({ ...s, ...patch });
  return (
    <div className="grid2">
      <Choice id={`cs-bps${n}`} text="Bit rate (kbps)" hint={HINTS.bps} kind={n === 1 ? 'bps1' : 'bps2'} value={s.bps} onChange={(bps) => set({ bps })} />
      <Choice id={`cs-fps${n}`} text="Frame rate (fps)" hint={HINTS.fps} kind="fps" value={s.fps} onChange={(fps) => set({ fps })} />
      <Choice id={`cs-gop${n}`} text="Key frame interval" hint={HINTS.gop} kind="gop" value={s.gop} onChange={(gop) => set({ gop })} />
      <Choice id={`cs-grade${n}`} text="Image quality (1 = best)" hint={HINTS.grade} kind="grade" value={s.imagegrade} onChange={(imagegrade) => set({ imagegrade })} />
      <label>
        Bit rate control
        <select id={`cs-brmode${n}`} value={s.brmode} onChange={(e) => set({ brmode: Number(e.target.value) })}>
          <option value={1}>VBR</option>
          <option value={0}>CBR</option>
        </select>
        <small className="hint">{HINTS.mode}</small>
      </label>
      <span id={`cs-res${n}`} className="muted">{`${s.width}×${s.height} (fixed)`}</span>
    </div>
  );
}

const edit = (s: VideoStream): StreamEdit => ({ bps: s.bps, fps: s.fps, gop: s.gop, imagegrade: s.imagegrade, brmode: s.brmode });

export function VideoTab() {
  const { selected } = useCamera();
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [isError, setIsError] = useState(false);
  const loadedProfile = useRef<number | null>(null);
  const [needsLogin, setNeedsLogin] = useState(false);

  const say = (text: string, error = false) => { setStatus(text); setIsError(error); };

  // A different camera was picked (or removed): the loaded values no longer belong to it.
  const lastIp = useRef(selected?.ip ?? null);
  useEffect(() => {
    const ip = selected?.ip ?? null;
    if (lastIp.current === ip) return;
    lastIp.current = ip;
    setForm(null);
  }, [selected?.ip]);

  async function load(keepStatus = false): Promise<void> {
    setBusy(true);
    if (!keepStatus) say('Reading settings from the camera…');
    const r = await window.api.camera.getVideo();
    setBusy(false);
    if (!r.ok) {
      say(r.error, true);
      setForm(null);
      setNeedsLogin(r.error.includes('(401)')); // the camera's password is not the one the app has
      return;
    }
    setNeedsLogin(false);
    const { ip, video, profiles } = r.value;
    loadedProfile.current = video.profile;
    setForm({ ip, profiles, profile: video.profile, s1: video.stream1, s2: video.stream2 });
    if (!keepStatus) say('Loaded. Change values and click Apply.');
  }

  async function apply() {
    if (!form) return;
    setBusy(true);
    say('Writing settings to the camera…');
    const r = await window.api.camera.setVideo({ stream1: edit(form.s1), stream2: edit(form.s2), profile: form.profile });
    setBusy(false);
    if (!r.ok) { say(`Not applied: ${r.error}`, true); return; }
    say('Applied. Reloading from the camera to confirm…');
    await sleep(form.profile !== loadedProfile.current ? 4000 : 1500);
    await load(true);
    say('Applied and confirmed from the camera.');
  }

  function preset() {
    if (!form) return;
    setForm({
      ...form,
      s1: { ...form.s1, bps: 3072, gop: 20, fps: 20, imagegrade: 1, brmode: 1 },
      s2: { ...form.s2, gop: 20 },
    });
    say('Preset filled in. Click Apply to send it to the camera.');
  }

  return (
    <div id="cs-video">
      <div className="row">
        <button id="cs-load" disabled={busy} onClick={() => { load().catch(() => {}); }}>Load from camera</button>
        <span id="cs-camera" className="muted">{form ? `Camera ${form.ip}` : ''}</span>
      </div>
      {needsLogin && <CameraLogin onSaved={() => { load().catch(() => {}); }} />}
      {form && (
        <div id="cs-form">
          <div className="grid2">
            <label>
              Codec
              <select id="cs-profile" value={form.profile} onChange={(e) => setForm({ ...form, profile: Number(e.target.value) })}>
                {form.profiles.map((name, i) => <option key={name} value={i}>{name}</option>)}
              </select>
              <small className="hint">How video is compressed. H.264 plays in more apps and in this window directly; H.265 uses less data but the app has to convert it.</small>
            </label>
          </div>
          <h3>Main stream</h3>
          <StreamFields n={1} s={form.s1} onChange={(s1) => setForm({ ...form, s1 })} />
          <h3>Sub stream (grid view)</h3>
          <StreamFields n={2} s={form.s2} onChange={(s2) => setForm({ ...form, s2 })} />
          <div className="row">
            <button id="cs-preset" onClick={preset}>Fill notebook preset</button>
            <button id="cs-apply" disabled={busy} onClick={() => { apply().catch((e: Error) => say(`Not applied: ${e.message}`, true)); }}>Apply to camera</button>
          </div>
          <p className="muted">In the lists: ★ best or recommended, ✓ good, ~ ok, ✗ bad for reading a notebook.</p>
          <p className="muted">Notebook preset: main stream 3072 kbps (3 Mbps), key frame every 20 frames, VBR, best quality. The video restarts for a few seconds after Apply.</p>
        </div>
      )}
      <p id="cs-status" className={`muted${isError ? ' error' : ''}`} role="status">{status}</p>
    </div>
  );
}
