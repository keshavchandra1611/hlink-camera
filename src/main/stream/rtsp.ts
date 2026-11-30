import { runFfprobe } from './ffmpeg';

export const PROBE_PATHS = ['11', '12', 'onvif1', 'onvif2', 'live/ch0', 'stream1', 'h264', 'Streaming/Channels/101'];

export function buildRtspUrl({ ip, path = '11', user, pass }: { ip: string | null; path?: string; user?: string | null; pass?: string | null }): string {
  let auth = '';
  if (user) auth = `${encodeURIComponent(user)}${pass ? `:${encodeURIComponent(pass)}` : ''}@`;
  return `rtsp://${auth}${ip}:554/${String(path).replace(/^\/+/, '')}`;
}

const PROBE_ARGS = ['-v', 'error', '-rtsp_transport', 'tcp', '-timeout', '4000000'];

async function defaultRunProbe(url: string): Promise<boolean> {
  const { ok } = await runFfprobe([...PROBE_ARGS, '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', url]);
  return ok;
}

export async function probePath(ip: string, { user, pass, runProbe = defaultRunProbe }: { user?: string | null; pass?: string | null; runProbe?: (url: string) => Promise<boolean> } = {}): Promise<string | null> {
  for (const path of PROBE_PATHS) {
    if (await runProbe(buildRtspUrl({ ip, path, user, pass }))) return path;
  }
  return null;
}

// Returns 'h264' | 'hevc' | other codec name, or null when it could not be determined.
export async function probeCodec(url: string): Promise<string | null> {
  const { ok, stdout } = await runFfprobe([...PROBE_ARGS, '-select_streams', 'v:0', '-show_entries', 'stream=codec_name', '-of', 'csv=p=0', url]);
  return ok && stdout ? stdout.split('\n')[0].trim() : null;
}

