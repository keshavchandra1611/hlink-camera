const crypto = require('node:crypto');
const { WebSocketServer } = require('ws');

const MAX_PENDING_BYTES = 8 * 1024 * 1024;
const MAX_BUFFERED_BYTES = 32 * 1024 * 1024;

function createStreamServer({ startFfmpeg, probeCodec, onExit, onLive } = {}) {
  let wss = null;
  let ff = null;
  let client = null;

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

  async function start(url) {
    stop();
    const codec = probeCodec ? await probeCodec(url) : undefined;
    const token = crypto.randomBytes(16).toString('hex');
    const server = new WebSocketServer({
      host: '127.0.0.1',
      port: 0,
      verifyClient: ({ req }) => {
        try {
          return new URL(req.url, 'http://x').searchParams.get('t') === token;
        } catch {
          return false;
        }
      },
    });
    wss = server;
    await new Promise((resolve, reject) => {
      server.once('listening', resolve);
      server.once('error', reject);
    });
    const pending = [];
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
      onData: (chunk) => {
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
    return { port: server.address().port, token };
  }

  return { start, stop };
}

module.exports = { createStreamServer };
