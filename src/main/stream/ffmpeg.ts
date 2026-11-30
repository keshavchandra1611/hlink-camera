import fs from 'node:fs';
import path from 'node:path';
import childProcess from 'node:child_process';
import type { ChildProcess } from 'node:child_process';

const live = new Set<ChildProcess>();
process.on('exit', () => {
  for (const child of live) {
    try { child.kill('SIGKILL'); } catch { /* already gone */ }
  }
});

// Looks for the copy that ships with the app (the ffmpeg-static / ffprobe-static packages), if installed.
function bundledBinary(name: string): string | null {
  try {
    const found: unknown = name === 'ffprobe' ? require('ffprobe-static').path : require('ffmpeg-static');
    if (typeof found !== 'string' || !fs.existsSync(found)) return null;
    // Inside a packaged app the real file sits next to app.asar, not inside it.
    return found.replace('app.asar' + path.sep, 'app.asar.unpacked' + path.sep);
  } catch {
    return null; // package not installed
  }
}

// Order: a copy installed on this computer (known to work), then the one that ships with the app, then PATH.
export function resolveBinary(name: string): string {
  const exe = process.platform === 'win32' ? `${name}.exe` : name;
  for (const dir of ['/opt/homebrew/bin', '/usr/local/bin']) {
    const p = `${dir}/${exe}`;
    if (fs.existsSync(p)) return p;
  }
  const bundled = bundledBinary(name);
  if (bundled && fs.existsSync(bundled)) return bundled;
  return exe; // fall back to PATH
}

// Only copy when the camera is known to send H.264; HEVC (and unknown) is transcoded
// because Chromium MSE cannot be relied on to play HEVC.
export function buildFfmpegArgs(url: string, { codec }: { codec?: string | null } = {}): string[] {
  const args = [
    '-hide_banner', '-nostdin', '-loglevel', 'error',
    '-rtsp_transport', 'tcp',
    '-timeout', '5000000',
    '-fflags', 'nobuffer',
    '-flags', 'low_delay',
    '-i', url,
  ];
  if (codec === 'h264') {
    args.push('-c:v', 'copy');
  } else {
    args.push(
      '-c:v', 'libx264', '-preset', 'ultrafast', '-tune', 'zerolatency',
      '-vf', 'scale=-2:720', '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-level', '4.0',
      '-g', '10', // a keyframe every 0.5 s so the player can start and recover quickly
    );
  }
  // Send a small piece every ~50 ms instead of one per keyframe (that made the video arrive in 1.5 s bursts).
  args.push(
    '-an', '-flush_packets', '1', '-muxdelay', '0', '-muxpreload', '0', '-frag_duration', '50000',
    '-f', 'mp4', '-movflags', 'frag_keyframe+empty_moov+default_base_moof', 'pipe:1',
  );
  return args;
}

export function classifyStderr(text: string): 'auth-required' | 'not-found' | null {
  if (/401|unauthorized/i.test(text)) return 'auth-required';
  if (/404|not found/i.test(text)) return 'not-found';
  return null;
}

export function redact(text: unknown): string {
  return String(text).replace(/(\w+):\/\/[^@\s/]*@/g, '$1://***@');
}

export interface ExitInfo {
  code: number | null;
  signal?: NodeJS.Signals | null;
  reason?: 'auth-required' | 'not-found' | null;
  missing?: boolean;
  message: string;
}

export interface StartOptions {
  spawn?: typeof childProcess.spawn;
  onData?: (chunk: Buffer) => void;
  onExit?: (info: ExitInfo) => void;
  codec?: string | null;
}

export interface FfmpegHandle { stop(): void }

export function startFfmpeg(url: string, { spawn = childProcess.spawn, onData, onExit, codec }: StartOptions = {}): FfmpegHandle {
  let stopped = false;
  let reported = false;
  let exited = false;
  let stderr = '';
  let child: ChildProcess;

  const report = (info: ExitInfo) => {
    if (reported || stopped) return;
    reported = true;
    if (onExit) onExit(info);
  };

  try {
    child = spawn(resolveBinary('ffmpeg'), buildFfmpegArgs(url, { codec }), { stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (err) {
    setImmediate(() => report({ code: null, message: `Could not start ffmpeg: ${redact((err as Error).message)}` }));
    return { stop() { stopped = true; } };
  }
  live.add(child);

  child.stdout!.on('data', (chunk: Buffer) => { if (!stopped && onData) onData(chunk); });
  child.stderr!.on('data', (d: Buffer) => { stderr = (stderr + d.toString()).slice(-4000); });
  child.on('error', (err: NodeJS.ErrnoException) => {
    exited = true;
    live.delete(child);
    const missing = err && err.code === 'ENOENT';
    report({
      code: null,
      missing,
      message: missing ? 'ffmpeg was not found on this computer and the copy that ships with the app is missing. Run npm install in the app folder, or install ffmpeg.' : `ffmpeg failed: ${redact(err.message)}`,
    });
  });
  child.on('exit', (code, signal) => {
    exited = true;
    live.delete(child);
    const lines = stderr.split('\n').map((l) => l.trim()).filter(Boolean);
    report({
      code,
      signal,
      reason: classifyStderr(stderr),
      message: redact(lines.at(-1) || `ffmpeg exited (code ${code}${signal ? `, ${signal}` : ''})`),
    });
  });

  return {
    stop() {
      if (stopped) return;
      stopped = true;
      if (exited) return;
      try { child.kill('SIGTERM'); } catch { /* ignore */ }
      const t = setTimeout(() => {
        if (!exited) { try { child.kill('SIGKILL'); } catch { /* ignore */ } }
      }, 2000);
      if (t.unref) t.unref();
    },
  };
}

// Runs ffprobe and resolves { ok, stdout }. Never rejects.
export function runFfprobe(args: string[], { spawn = childProcess.spawn, killAfterMs = 10000 }: { spawn?: typeof childProcess.spawn; killAfterMs?: number } = {}): Promise<{ ok: boolean; stdout: string }> {
  return new Promise((resolve) => {
    let out = '';
    let done = false;
    let child: ChildProcess | undefined;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ ok, stdout: out.trim() });
    };
    const timer: NodeJS.Timeout = setTimeout(() => { try { child?.kill('SIGKILL'); } catch { /* ignore */ } finish(false); }, killAfterMs);
    try {
      child = spawn(resolveBinary('ffprobe'), args, { stdio: ['ignore', 'pipe', 'ignore'] });
    } catch {
      finish(false);
      return;
    }
    child.stdout!.on('data', (d: Buffer) => { out += d; });
    child.on('error', () => finish(false));
    child.on('exit', (code) => finish(code === 0));
  });
}

