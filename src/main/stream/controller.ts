import { buildRtspUrl } from './rtsp';
import type { StreamServer } from './server';
import type { ExitInfo } from './ffmpeg';
import type { DiscoveryResult, StreamStatus } from '../../shared/types';

const IPV4 = /^(\d{1,3}\.){3}\d{1,3}$/;
const SAFE_PATH = /^[A-Za-z0-9._~\-/]+$/;
const MAX_RETRIES = 3;

type Creds = { user?: string; pass?: string } | null;

export interface ControllerOptions {
  makeServer: (hooks: { onLive: () => void; onExit: (info: ExitInfo) => void }) => StreamServer;
  send: (status: StreamStatus) => void;
  getCredentials?: () => Creds;
  discover?: () => Promise<DiscoveryResult>;
  saveIp?: (ip: string) => void;
  getPath?: () => unknown;
  savePath?: (path: string) => void;
  probePath?: (ip: string, creds: { user?: string | null; pass?: string | null }) => Promise<string | null>;
  /**
   * Called when this computer cannot convert video. Makes the camera send H.264 and resolves 'switched' (the camera
   * needs a moment to restart its video) or 'already' (it was H.264 all along, so the video can simply be copied).
   */
  useH264?: (ip: string) => Promise<'switched' | 'already'>;
  sleep?: (ms: number) => Promise<void>;
}

// Orchestrates one live stream: start, auth/path handling, reconnect with backoff.
export function createStreamController({
  makeServer, send, getCredentials, discover, saveIp, getPath, savePath, probePath, useH264,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
}: ControllerOptions) {
  let server: StreamServer | null = null;
  let ip: string | null = null;
  let path = '11';
  let generation = 0;
  let attempt = 0;
  let discovered = false;
  let pathProbed = false;
  let triedH264 = false;
  let knownCodec: string | undefined;

  function teardown(): void {
    if (server) { try { server.stop(); } catch { /* ignore */ } }
    server = null;
  }

  async function launch(gen: number): Promise<void> {
    if (gen !== generation) return;
    const creds = getCredentials ? getCredentials() : null;
    const url = buildRtspUrl({ ip, path, user: creds && creds.user, pass: creds && creds.pass });
    try {
      server = makeServer({
        onLive: () => {
          if (gen !== generation) return;
          attempt = 0;
          discovered = false;
          send({ state: 'live' });
        },
        onExit: (info) => handleExit(gen, info),
      });
      const { port, token } = await server!.start(url, knownCodec ? { codec: knownCodec } : undefined);
      if (gen !== generation) return;
      send({ state: 'connecting', port, token });
    } catch (err) {
      if (gen === generation) send({ state: 'error', message: `Could not start stream: ${(err as Error).message}` });
    }
  }

  async function handleExit(gen: number, info: ExitInfo): Promise<void> {
    if (gen !== generation) return;
    teardown();
    if (info.reason === 'auth-required') {
      send({ state: 'auth-required', message: 'The camera requires a username and password.' });
      return;
    }
    if (info.missing) {
      send({ state: 'error', message: info.message });
      return;
    }
    if (info.noEncoder) {
      if (triedH264 || !useH264 || !ip) { send({ state: 'error', message: info.message }); return; }
      triedH264 = true;
      send({ state: 'connecting', message: "This computer cannot convert video, so the camera is being set to H.264…" });
      try {
        const how = await useH264(ip);
        if (gen !== generation) return;
        if (how === 'already') knownCodec = 'h264'; // it was H.264 already; ffmpeg just could not tell
        else await sleep(5000); // the camera restarts its video after the change
      } catch (err) {
        if (gen === generation) send({ state: 'error', message: `${info.message} (Switching the camera to H.264 failed: ${(err as Error).message})` });
        return;
      }
      if (gen !== generation) return;
      return launch(gen);
    }
    if (info.reason === 'not-found' && !pathProbed && probePath) {
      pathProbed = true;
      send({ state: 'connecting', message: 'Looking for the stream path…' });
      const creds = getCredentials ? getCredentials() : null;
      const found = await probePath(ip!, { user: creds && creds.user, pass: creds && creds.pass });
      if (gen !== generation) return;
      if (!found) {
        send({ state: 'error', message: 'No known RTSP path worked on this camera.' });
        return;
      }
      path = found;
      if (savePath) savePath(found);
      return launch(gen);
    }
    attempt += 1;
    if (attempt > MAX_RETRIES) {
      send({ state: 'error', message: `Stream lost: ${info.message || 'unknown error'}` });
      return;
    }
    send({ state: 'reconnecting', message: info.message });
    if (!discovered && discover) {
      discovered = true;
      try {
        const { cameras } = await discover();
        if (gen !== generation) return;
        // Only follow a camera to a new address when the answer is unambiguous.
        if (cameras.length === 1 && cameras[0].ip !== ip && !cameras.some((c) => c.ip === ip)) {
          ip = cameras[0].ip;
          if (saveIp) saveIp(ip);
        }
      } catch { /* keep the old ip */ }
    }
    await sleep(1000 * 2 ** (attempt - 1));
    return launch(gen);
  }

  return {
    async start({ ip: newIp }: { ip?: unknown }): Promise<void> {
      teardown();
      generation += 1;
      if (typeof newIp !== 'string' || !IPV4.test(newIp)) {
        send({ state: 'error', message: 'Invalid camera address.' });
        return;
      }
      ip = newIp;
      attempt = 0;
      discovered = false;
      pathProbed = false;
      triedH264 = false;
      knownCodec = undefined;
      const saved = getPath ? getPath() : null;
      path = typeof saved === 'string' && SAFE_PATH.test(saved) ? saved : '11';
      send({ state: 'connecting' });
      await launch(generation);
    },
    stop(): void {
      generation += 1;
      teardown();
    },
  };
}

