const net = require('node:net');

function tcpConnect(host, port, timeoutMs) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
    socket.connect(port, host);
  });
}

async function sweepPort(hosts, port, { connect = tcpConnect, timeoutMs = 800, concurrency = 64 } = {}) {
  const found = [];
  let next = 0;
  async function worker() {
    while (next < hosts.length) {
      const host = hosts[next++];
      try {
        if (await connect(host, port, timeoutMs)) found.push(host);
      } catch { /* treat as closed */ }
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, hosts.length)) }, worker));
  return found;
}

module.exports = { sweepPort, tcpConnect };
