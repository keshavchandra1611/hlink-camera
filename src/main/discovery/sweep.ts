import net from 'node:net';

export function tcpConnect(host: string, port: number, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let done = false;
    const finish = (ok: boolean) => {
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

export async function sweepPort(
  hosts: string[],
  port: number,
  { connect = tcpConnect, timeoutMs = 800, concurrency = 64 }: { connect?: (host: string, port: number, timeoutMs: number) => Promise<boolean>; timeoutMs?: number; concurrency?: number } = {},
): Promise<string[]> {
  const found: string[] = [];
  let next = 0;
  async function worker(): Promise<void> {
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

