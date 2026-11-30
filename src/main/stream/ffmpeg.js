const fs = require('node:fs');
const childProcess = require('node:child_process');

const live = new Set();
process.on('exit', () => {
  for (const child of live) {
    try { child.kill('SIGKILL'); } catch { /* already gone */ }
  }
});

function resolveBinary(name) {
  for (const dir of ['/opt/homebrew/bin', '/usr/local/bin']) {
    const p = `${dir}/${name}`;
    if (fs.existsSync(p)) return p;
  }
  return name; // fall back to PATH
}

// Only copy when the camera is known to send H.264; HEVC (and unknown) is transcoded
// because Chromium MSE cannot be relied on to play HEVC.
function buildFfmpegArgs(url, { codec } = {}) {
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

function classifyStderr(text) {
  if (/401|unauthorized/i.test(text)) return 'auth-required';
  if (/404|not found/i.test(text)) return 'not-found';
  return null;
}

function redact(text) {
  return String(text).replace(/(\w+):\/\/[^@\s/]*@/g, '$1://***@');
}

function startFfmpeg(url, { spawn = childProcess.spawn, onData, onExit, codec } = {}) {
  let stopped = false;
  let reported = false;
  let exited = false;
  let stderr = '';
  let child;

  const report = (info) => {
    if (reported || stopped) return;
    reported = true;
    if (onExit) onExit(info);
  };

  try {
    child = spawn(resolveBinary('ffmpeg'), buildFfmpegArgs(url, { codec }), { stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (err) {
    setImmediate(() => report({ code: null, message: `Could not start ffmpeg: ${redact(err.message)}` }));
    return { stop() { stopped = true; } };
  }
  live.add(child);

  child.stdout.on('data', (chunk) => { if (!stopped && onData) onData(chunk); });
  child.stderr.on('data', (d) => { stderr = (stderr + d.toString()).slice(-4000); });
  child.on('error', (err) => {
    exited = true;
    live.delete(child);
    const missing = err && err.code === 'ENOENT';
    report({
      code: null,
      missing,
      message: missing ? 'ffmpeg was not found. Install it (brew install ffmpeg).' : `ffmpeg failed: ${redact(err.message)}`,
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
function runFfprobe(args, { spawn = childProcess.spawn, killAfterMs = 10000 } = {}) {
  return new Promise((resolve) => {
    let out = '';
    let done = false;
    let child;
    const finish = (ok) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ ok, stdout: out.trim() });
    };
    const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* ignore */ } finish(false); }, killAfterMs);
    try {
      child = spawn(resolveBinary('ffprobe'), args, { stdio: ['ignore', 'pipe', 'ignore'] });
    } catch {
      finish(false);
      return;
    }
    child.stdout.on('data', (d) => { out += d; });
    child.on('error', () => finish(false));
    child.on('exit', (code) => finish(code === 0));
  });
}

module.exports = { buildFfmpegArgs, startFfmpeg, classifyStderr, resolveBinary, runFfprobe, redact };
