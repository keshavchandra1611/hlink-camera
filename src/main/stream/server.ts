import crypto from 'node:crypto';
import { WebSocketServer, type WebSocket } from 'ws';
import type { Encoder, ExitInfo, FfmpegHandle, StartOptions } from './ffmpeg';

const MAX_PENDING_BYTES = 8 * 1024 * 1024;
const MAX_BUFFERED_BYTES = 32 * 1024 * 1024;

export interface StreamServerOptions {
  startFfmpeg: (url: string, opts: StartOptions) => FfmpegHandle;
  probeCodec?: (url: string) => Promise<string | null>;
  /** which H.264 encoder this computer has (only asked when the camera video must be converted) */
  probeEncoder?: () => Promise<Encoder | null>;
  onExit?: (info: ExitInfo) => void;
  onLive?: () => void;
}

export interface StreamServer {
  /** `codec` skips the probe when the caller already knows what the camera sends */
  start(url: string, opts?: { codec?: string }): Promise<{ port: number; token: string }>;
  stop(): void;
}

export function createStreamServer({ startFfmpeg, probeCodec, probeEncoder, onExit, onLive }: StreamServerOptions): StreamServer {
  let wss: WebSocketServer | null = null;
  let ff: FfmpegHandle | null = null;
  let client: WebSocket | null = null;

  function stop() {
    const f = ff;
    const w = wss;
    ff = null;
    wss = null;
    client = null;
    if (f) f.stop();
    if (w) {
      for (const c of w.clients) c.terminate();
      w.close();
    }
  }

  async function start(url: string, opts: { codec?: string } = {}): Promise<{ port: number; token: string }> {
    stop();
    const codec = opts.codec ?? (probeCodec ? await probeCodec(url) : undefined);
    const encoder = codec !== 'h264' && probeEncoder ? await probeEncoder() : undefined;
    const token = crypto.randomBytes(16).toString('hex');
    const server = new WebSocketServer({
      host: '127.0.0.1',
      port: 0,
      verifyClient: ({ req }: { req: { url?: string } }) => {
        try {
          return new URL(req.url ?? '/', 'http://x').searchParams.get('t') === token;
        } catch {
          return false;
        }
      },
    });
    wss = server;
    await new Promise<void>((resolve, reject) => {
      server.once('listening', resolve);
      server.once('error', reject);
    });
    const pending: Buffer[] = [];
    let pendingBytes = 0;
    let first = true;

    server.on('connection', (ws) => {
      if (client) { ws.close(1013, 'busy'); return; }
      client = ws;
      ws.on('close', () => { if (client === ws) client = null; });
      ws.on('error', () => {});
      for (const chunk of pending.splice(0)) ws.send(chunk, { binary: true });
      pendingBytes = 0;
    });

    ff = startFfmpeg(url, {
      codec,
      encoder,
      onData: (chunk: Buffer) => {
        if (first) { first = false; if (onLive) onLive(); }
        if (client && client.readyState === 1) {
          if (client.bufferedAmount > MAX_BUFFERED_BYTES) client.terminate();
          else client.send(chunk, { binary: true });
        } else if (!client && pendingBytes < MAX_PENDING_BYTES) {
          pending.push(chunk);
          pendingBytes += chunk.length;
        }
      },
      onExit: (info) => { if (server === wss && onExit) onExit(info); },
    });
    return { port: (server.address() as { port: number }).port, token };
  }

  return { start, stop };
}

