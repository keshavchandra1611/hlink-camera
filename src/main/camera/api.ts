// Client for the camera's own Hi3510-style CGI (the same calls its web settings page makes).
// Read:  GET /cgi-bin/hi3510/param.cgi?cmd=getvencattr&-chn=011&cmd=getvencattr&-chn=012&cmd=getvideoattr
// Write: GET /cgi-bin/hi3510/param.cgi?cmd=setvencattr&-chn=11&-bps=..&-fps=..&-brmode=..&-gop=..&-imagegrade=..
import type { StreamEdit, VideoSettings, VideoStream } from '../../shared/types';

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

export interface Creds { user?: string; pass?: string }
type FetchLike = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<{ status: number; ok: boolean; text(): Promise<string> }>;

export function createCameraApi({ fetchImpl = fetch as unknown as FetchLike, timeoutMs = 8000 }: { fetchImpl?: FetchLike; timeoutMs?: number } = {}) {
  async function call(ip: string | undefined, query: string, { user = 'admin', pass = 'admin' }: Creds = {}): Promise<string> {
    if (!/^[0-9.]+$/.test(String(ip || ''))) throw new Error('No camera IP selected');
    const url = `http://${ip}${CGI}?${query}`;
    const res = await fetchImpl(url, {
      headers: { Authorization: `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}` },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (res.status === 401) throw new Error('Camera rejected the login (401). Check the username and password.');
    if (!res.ok) throw new Error(`Camera replied HTTP ${res.status}`);
    return res.text();
  }

  return {
    async getVideo(ip: string | undefined, creds?: Creds): Promise<VideoSettings> {
      const text = await call(ip, 'cmd=getvencattr&-chn=011&cmd=getvencattr&-chn=012&cmd=getvideoattr', creds);
      const v = parseVideo(parseVars(text));
      if (!v.stream1.bps) throw new Error('Unexpected reply from the camera (no video settings found)');
      return v;
    },
    async setStream(ip: string | undefined, n: number, settings: StreamEdit, creds?: Creds) {
      return call(ip, buildSetVenc(n, settings), creds);
    },
    async setCodec(ip: string | undefined, video: { videomode: string; vinorm: string; profile: number }, creds?: Creds) {
      return call(ip, buildSetVideo(video), creds);
    },
  };
}

