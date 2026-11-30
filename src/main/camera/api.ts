// Client for the camera's own Hi3510-style CGI (the same calls its web settings page makes).
// Read:  GET /cgi-bin/hi3510/param.cgi?cmd=getvencattr&-chn=011&cmd=getvencattr&-chn=012&cmd=getvideoattr
// Write: GET /cgi-bin/hi3510/param.cgi?cmd=setvencattr&-chn=11&-bps=..&-fps=..&-brmode=..&-gop=..&-imagegrade=..
import type { DetectionSettings, ImageRanges, ImageSettings, Infrared, StreamEdit, VideoSettings, VideoStream } from '../../shared/types';

const CGI = '/cgi-bin/hi3510/param.cgi';
export const PROFILES = ['H264 baseline', 'H264 main', 'H264 high', 'H265 main']; // index = -profile value
type Range = readonly [number, number];
export const LIMITS: { bps: Record<1 | 2, Range>; fps: Range; gop: Range; imagegrade: Range } = {
  bps: { 1: [32, 6144], 2: [32, 2048] },
  fps: [1, 20],
  gop: [2, 300],
  imagegrade: [1, 6],
};

// `var name="value";` lines -> { name: 'value' }
export function parseVars(text: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /var\s+([A-Za-z0-9_]+)\s*=\s*"([^"]*)"\s*;/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(String(text)))) out[m[1]] = m[2];
  return out;
}

export function parseVideo(vars: Record<string, string>): VideoSettings {
  const stream = (n: 1 | 2): VideoStream => ({
    chn: n === 1 ? 11 : 12,
    width: Number(vars[`width_${n}`]),
    height: Number(vars[`height_${n}`]),
    bps: Number(vars[`bps_${n}`]),
    fps: Number(vars[`fps_${n}`]),
    gop: Number(vars[`gop_${n}`]),
    brmode: Number(vars[`brmode_${n}`]), // 0 = CBR, 1 = VBR
    imagegrade: Number(vars[`imagegrade_${n}`]),
  });
  return {
    videomode: vars.videomode,
    vinorm: vars.vinorm, // P = 50 Hz, N = 60 Hz
    profile: Number(vars.profile),
    stream1: stream(1),
    stream2: stream(2),
  };
}

function inRange(name: string, v: unknown, [lo, hi]: Range): void {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < lo || v > hi) throw new Error(`${name} must be a whole number from ${lo} to ${hi}`);
}

// Validates and builds the query for one stream. `n` is 1 (main, chn 11) or 2 (sub, chn 12).
export function buildSetVenc(n: number, s: StreamEdit): string {
  if (n !== 1 && n !== 2) throw new Error('stream must be 1 or 2');
  inRange(`Stream ${n} bit rate`, s.bps, LIMITS.bps[n]);
  inRange(`Stream ${n} frame rate`, s.fps, LIMITS.fps);
  inRange(`Stream ${n} key frame interval`, s.gop, LIMITS.gop);
  inRange(`Stream ${n} image quality`, s.imagegrade, LIMITS.imagegrade);
  if (s.brmode !== 0 && s.brmode !== 1) throw new Error('Bit rate control must be CBR (0) or VBR (1)');
  const chn = n === 1 ? 11 : 12;
  return `cmd=setvencattr&-chn=${chn}&-bps=${s.bps}&-fps=${s.fps}&-brmode=${s.brmode}&-gop=${s.gop}&-imagegrade=${s.imagegrade}`;
}

// Codec/profile change. videomode and vinorm must be sent back unchanged (they describe resolution and 50/60 Hz).
export function buildSetVideo({ videomode, vinorm, profile }: { videomode: string; vinorm: string; profile: number }): string {
  if (!/^\d+$/.test(String(videomode))) throw new Error('videomode is missing; read the camera first');
  if (vinorm !== 'P' && vinorm !== 'N') throw new Error('vinorm must be P or N');
  if (!Number.isInteger(profile) || profile < 0 || profile >= PROFILES.length) throw new Error('profile is out of range');
  return `cmd=setvideoattr&-videomode=${videomode}&-vinorm=${vinorm}&-profile=${profile}`;
}

/**
 * Picture-control ranges. The camera's own page picks them from the 6th character of the model code;
 * this repeats that table (models with no special letter use the default).
 */
export function rangesForModel(model: string): ImageRanges {
  const c = String(model || '').charAt(5);
  if (c === 'h') return { brightness: [0, 6], contrast: [0, 8], saturation: [0, 6], sharpness: [0, 4], hue: [0, 100] };
  if (c === 'k') return { brightness: [0, 255], contrast: [0, 255], saturation: [0, 255], sharpness: [0, 255], hue: [0, 100] };
  return { brightness: [0, 100], contrast: [0, 100], saturation: [0, 255], sharpness: [0, 100], hue: [0, 100] };
}

const onOff = (v: unknown): boolean => String(v) === 'on';

export function parseImage(vars: Record<string, string>): ImageSettings {
  const infrared: Infrared = vars.infraredstat === 'open' || vars.infraredstat === 'close' ? vars.infraredstat : 'auto';
  return {
    brightness: Number(vars.brightness),
    contrast: Number(vars.contrast),
    saturation: Number(vars.saturation),
    sharpness: Number(vars.sharpness),
    hue: Number(vars.hue),
    flip: onOff(vars.flip),
    mirror: onOff(vars.mirror),
    wdr: onOff(vars.wdr),
    wdrvalue: Number(vars.wdrvalue),
    imageType: Number(vars.display_mode),
    infrared,
  };
}

/** Validates and builds the picture-control query (same fields the camera's own page sends). */
export function buildSetImage(img: ImageSettings, ranges: ImageRanges): string {
  inRange('Brightness', img.brightness, ranges.brightness);
  inRange('Contrast', img.contrast, ranges.contrast);
  inRange('Saturation', img.saturation, ranges.saturation);
  inRange('Sharpness', img.sharpness, ranges.sharpness);
  inRange('Hue', img.hue, ranges.hue);
  if (img.imageType !== 0 && img.imageType !== 1) throw new Error('Image profile must be 0 or 1; read the camera first');
  if (!Number.isInteger(img.wdrvalue) || img.wdrvalue < 0) throw new Error('WDR value is missing; read the camera first');
  const flag = (b: boolean) => (b ? 'on' : 'off');
  return `cmd=setimageattr&-image_type=${img.imageType}&-brightness=${img.brightness}&-contrast=${img.contrast}&-saturation=${img.saturation}&-sharpness=${img.sharpness}&-hue=${img.hue}&-flip=${flag(img.flip)}&-mirror=${flag(img.mirror)}&-wdr=${flag(img.wdr)}&-wdrvalue=${img.wdrvalue}`;
}

export function buildSetInfrared(mode: Infrared): string {
  if (mode !== 'auto' && mode !== 'open' && mode !== 'close') throw new Error('Night light must be auto, open or close');
  return `cmd=setinfrared&-infraredstat=${mode}`;
}

export function parseDetection(vars: Record<string, string>): DetectionSettings {
  return {
    enabled: vars.smd_enable === '1',
    type: vars.smd_type === '1' ? 'car' : 'human',
    showBox: vars.smd_rect === '1',
    sensitivity: Number(vars.smd_gthresh),
  };
}

export function buildSetDetection(d: DetectionSettings): string {
  inRange('Detection sensitivity', d.sensitivity, [1, 100]);
  if (d.type !== 'human' && d.type !== 'car') throw new Error('Detection type must be human or car');
  return `cmd=setsmdattr&-smd_enable=${d.enabled ? 1 : 0}&-smd_type=${d.type === 'car' ? 1 : 0}&-smd_gthresh=${d.sensitivity}&-smd_rect=${d.showBox ? 1 : 0}`;
}

export interface Creds { user?: string; pass?: string }
type FetchLike = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<{ status: number; ok: boolean; text(): Promise<string>; arrayBuffer?(): Promise<ArrayBuffer> }>;

/** Where this camera family serves its latest still picture (the first that exists is used). */
export const SNAPSHOT_PATHS = ['/tmpfs/auto.jpg', '/tmpfs/snap.jpg'];

/** True for a complete JPEG: starts with the start marker and ends with the end marker (a cut-off file does not). */
export function isJpeg(b: Uint8Array): boolean {
  if (b.length < 8 || b[0] !== 0xff || b[1] !== 0xd8) return false;
  for (let i = b.length - 1; i >= Math.max(1, b.length - 8); i--) if (b[i - 1] === 0xff && b[i] === 0xd9) return true;
  return false;
}

export function createCameraApi({ fetchImpl = fetch as unknown as FetchLike, timeoutMs = 8000, snapshotTimeoutMs = 4000 }: { fetchImpl?: FetchLike; timeoutMs?: number; snapshotTimeoutMs?: number } = {}) {
  async function request(ip: string | undefined, path: string, { user = 'admin', pass = 'admin' }: Creds = {}, timeout = timeoutMs) {
    if (!/^[0-9.]+$/.test(String(ip || ''))) throw new Error('No camera IP selected');
    const res = await fetchImpl(`http://${ip}${path}`, {
      headers: { Authorization: `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}` },
      signal: AbortSignal.timeout(timeout),
    });
    if (res.status === 401) throw new Error('Camera rejected the login (401). Check the username and password.');
    return res;
  }

  async function call(ip: string | undefined, query: string, creds: Creds = {}): Promise<string> {
    const res = await request(ip, `${CGI}?${query}`, creds);
    if (!res.ok) throw new Error(`Camera replied HTTP ${res.status}`);
    return res.text();
  }

  return {
    /** The camera's latest still picture as JPEG bytes (a fresh capture each time). */
    async snapshot(ip: string | undefined, creds?: Creds): Promise<Uint8Array> {
      for (const path of SNAPSHOT_PATHS) {
        const res = await request(ip, path, creds, snapshotTimeoutMs);
        if (res.status === 404) continue; // try the next known address
        if (!res.ok) throw new Error(`Camera replied HTTP ${res.status}`);
        if (!res.arrayBuffer) throw new Error('Cannot read picture data');
        const bytes = new Uint8Array(await res.arrayBuffer());
        if (!isJpeg(bytes)) throw new Error('The camera did not return a complete picture.');
        return bytes;
      }
      throw new Error('This camera does not offer snapshots at the usual address.');
    },
    async getVideo(ip: string | undefined, creds?: Creds): Promise<VideoSettings> {
      const text = await call(ip, 'cmd=getvencattr&-chn=011&cmd=getvencattr&-chn=012&cmd=getvideoattr', creds);
      const v = parseVideo(parseVars(text));
      if (!v.stream1.bps) throw new Error('Unexpected reply from the camera (no video settings found)');
      return v;
    },
    async setStream(ip: string | undefined, n: number, settings: StreamEdit, creds?: Creds) {
      return call(ip, buildSetVenc(n, settings), creds);
    },
    async getImage(ip: string | undefined, creds?: Creds): Promise<{ model: string; image: ImageSettings; ranges: ImageRanges }> {
      const text = await call(ip, 'cmd=getimageattr&cmd=getinfrared&cmd=getserverinfo', creds);
      const vars = parseVars(text);
      if (!vars.brightness) throw new Error('Unexpected reply from the camera (no picture settings found)');
      return { model: vars.model || '', image: parseImage(vars), ranges: rangesForModel(vars.model || '') };
    },
    /** Writes picture controls, and the night light only if it changed. */
    async setImage(ip: string | undefined, image: ImageSettings, creds?: Creds): Promise<string[]> {
      const current = await this.getImage(ip, creds);
      const replies = [await call(ip, buildSetImage(image, current.ranges), creds)];
      if (image.infrared !== current.image.infrared) replies.push(await call(ip, buildSetInfrared(image.infrared), creds));
      return replies;
    },
    async getDetection(ip: string | undefined, creds?: Creds): Promise<DetectionSettings> {
      const text = await call(ip, 'cmd=getsmdattr&cmd=getsmdex', creds);
      const vars = parseVars(text);
      if (!vars.smd_gthresh) throw new Error('Unexpected reply from the camera (no detection settings found)');
      return parseDetection(vars);
    },
    async setDetection(ip: string | undefined, d: DetectionSettings, creds?: Creds): Promise<string> {
      return call(ip, buildSetDetection(d), creds);
    },
    async setCodec(ip: string | undefined, video: { videomode: string; vinorm: string; profile: number }, creds?: Creds) {
      return call(ip, buildSetVideo(video), creds);
    },
  };
}

