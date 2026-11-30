// Image tab: flip, mirror, brightness, contrast, saturation, sharpness, hue, WDR and the night light.
import { useEffect, useRef, useState } from 'react';
import type { ImageRanges, ImageSettings, Infrared, Range } from '../../shared/types';
import { useCamera } from '../CameraContext';
import { CameraLogin } from './CameraLogin';

const NIGHT: Array<{ value: Infrared; text: string }> = [
  { value: 'auto', text: 'Auto (recommended)' },
  { value: 'open', text: 'Always on' },
  { value: 'close', text: 'Off' },
];

function Slider(props: { id: string; text: string; hint: string; range: Range; value: number; onChange: (v: number) => void }) {
  return (
    <label className="slider">
      <span className="slider-head">{props.text}<output>{props.value}</output></span>
      <input id={props.id} type="range" min={props.range[0]} max={props.range[1]} step={1} value={props.value} onChange={(e) => props.onChange(Number(e.target.value))} />
      <small className="hint">{props.hint}</small>
    </label>
  );
}

function Toggle(props: { id: string; text: string; hint: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="toggle">
      <span><input id={props.id} type="checkbox" checked={props.checked} onChange={(e) => props.onChange(e.target.checked)} /> {props.text}</span>
      <small className="hint">{props.hint}</small>
    </label>
  );
}

export function ImageTab() {
  const { selected } = useCamera();
  const [image, setImage] = useState<ImageSettings | null>(null);
  const [ranges, setRanges] = useState<ImageRanges | null>(null);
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
    setImage(null);
  }, [selected?.ip]);

  async function load(keepStatus = false): Promise<void> {
    setBusy(true);
    if (!keepStatus) say('Reading the picture settings from the camera…');
    const r = await window.api.camera.getImage();
    setBusy(false);
    if (!r.ok) {
      say(r.error, true);
      setImage(null);
      setNeedsLogin(r.error.includes('(401)'));
      return;
    }
    setNeedsLogin(false);
    setImage(r.value.image);
    setRanges(r.value.ranges);
    setIp(r.value.ip);
    if (!keepStatus) say('Loaded. Change values and click Apply.');
  }

  async function apply() {
    if (!image) return;
    setBusy(true);
    say('Writing the picture settings to the camera…');
    const r = await window.api.camera.setImage(image);
    setBusy(false);
    if (!r.ok) { say(`Not applied: ${r.error}`, true); return; }
    say('Applied. Reading back from the camera to confirm…');
    await load(true);
    say('Applied and confirmed from the camera.');
  }

  const set = (patch: Partial<ImageSettings>) => image && setImage({ ...image, ...patch });

  return (
    <div id="cs-image">
      <div className="row">
        <button id="img-load" disabled={busy} onClick={() => { load().catch(() => {}); }}>Load from camera</button>
        <span className="muted">{image ? `Camera ${ip}` : ''}</span>
      </div>
      {needsLogin && <CameraLogin onSaved={() => { load().catch(() => {}); }} />}
      {image && ranges && (
        <div className="tab-form">
          <h3>Direction</h3>
          <Toggle id="img-flip" text="Flip (turn upside down)" hint="Turns the picture upside down. Use it when the camera is mounted upside down." checked={image.flip} onChange={(flip) => set({ flip })} />
          <Toggle id="img-mirror" text="Mirror (left to right)" hint="Swaps left and right, like a mirror. Handwriting reads backwards if this is wrong." checked={image.mirror} onChange={(mirror) => set({ mirror })} />
          <h3>Picture</h3>
          <Slider id="img-brightness" text="Brightness" hint="How light the picture is. Raise it if the page looks dark." range={ranges.brightness} value={image.brightness} onChange={(brightness) => set({ brightness })} />
          <Slider id="img-contrast" text="Contrast" hint="Difference between light and dark. Higher makes pen strokes stand out." range={ranges.contrast} value={image.contrast} onChange={(contrast) => set({ contrast })} />
          <Slider id="img-saturation" text="Saturation" hint="How strong the colours are. Lower looks greyer." range={ranges.saturation} value={image.saturation} onChange={(saturation) => set({ saturation })} />
          <Slider id="img-sharpness" text="Sharpness" hint="Edge crispness. Too high adds grainy edges." range={ranges.sharpness} value={image.sharpness} onChange={(sharpness) => set({ sharpness })} />
          <Slider id="img-hue" text="Hue (colour tint)" hint="Shifts all colours. Leave at the middle unless colours look wrong." range={ranges.hue} value={image.hue} onChange={(hue) => set({ hue })} />
          <Toggle id="img-wdr" text="WDR (bright and dark together)" hint="Helps when a window or lamp makes part of the page too bright or too dark." checked={image.wdr} onChange={(wdr) => set({ wdr })} />
          <h3>Night light</h3>
          <label className="toggle">
            <select id="img-night" value={image.infrared} onChange={(e) => set({ infrared: e.target.value as Infrared })}>
              {NIGHT.map((n) => <option key={n.value} value={n.value}>{n.text}</option>)}
            </select>
            <small className="hint">The infrared light for dark rooms. Auto turns it on by itself when it gets dark.</small>
          </label>
          <div className="row">
            <button id="img-undo" disabled={busy} onClick={() => { load().catch(() => {}); }}>Undo changes</button>
            <button id="img-apply" disabled={busy} onClick={() => { apply().catch((e: Error) => say(`Not applied: ${e.message}`, true)); }}>Apply to camera</button>
          </div>
        </div>
      )}
      <p id="img-status" className={`muted${isError ? ' error' : ''}`} role="status">{status}</p>
    </div>
  );
}
