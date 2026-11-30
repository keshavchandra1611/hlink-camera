const { runFfprobe } = require('./ffmpeg');

const PROBE_PATHS = ['11', '12', 'onvif1', 'onvif2', 'live/ch0', 'stream1', 'h264', 'Streaming/Channels/101'];

function buildRtspUrl({ ip, path = '11', user, pass }) {
  let auth = '';
  if (user) auth = `${encodeURIComponent(user)}${pass ? `:${encodeURIComponent(pass)}` : ''}@`;
  return `rtsp://${auth}${ip}:554/${String(path).replace(/^\/+/, '')}`;
}

const PROBE_ARGS = ['-v', 'error', '-rtsp_transport', 'tcp', '-timeout', '4000000'];

async function defaultRunProbe(url) {
  const { ok } = await runFfprobe([...PROBE_ARGS, '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', url]);
  return ok;
}

async function probePath(ip, { user, pass, runProbe = defaultRunProbe } = {}) {
  for (const path of PROBE_PATHS) {
    if (await runProbe(buildRtspUrl({ ip, path, user, pass }))) return path;
  }
  return null;
}

// Returns 'h264' | 'hevc' | other codec name, or null when it could not be determined.
async function probeCodec(url) {
  const { ok, stdout } = await runFfprobe([...PROBE_ARGS, '-select_streams', 'v:0', '-show_entries', 'stream=codec_name', '-of', 'csv=p=0', url]);
  return ok && stdout ? stdout.split('\n')[0].trim() : null;
}

module.exports = { buildRtspUrl, PROBE_PATHS, probePath, probeCodec };
