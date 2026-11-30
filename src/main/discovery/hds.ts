// HDS discovery: UDP broadcast "SEARCH * HDS/1.0" on port 12222; the camera answers with its UID and IP.
// Protocol details from lamp-android-handover.md section 7.
import dgram from 'node:dgram';
import os from 'node:os';
import type { HdsDevice } from '../../shared/types';

export const HDS_PORT = 12222;
const SKIP_IFACE = /^(rmnet|ccmni|v4-|dummy|tun|utun|ipsec|awdl|llw|lo)/;

function randomClientId(len = 32): string {
  const abc = 'abcdefghijklmnopqrstuvwxyz';
  let s = '';
  for (let i = 0; i < len; i++) s += abc[Math.floor(Math.random() * abc.length)];
  return s;
}

export function buildSearch(clientId: string = randomClientId()): Buffer {
  return Buffer.from(
    `SEARCH * HDS/1.0\r\nCSeq:1\r\nClient-ID:${clientId}\r\nAccept-Type:text/HDP\r\nContent-Length:0\r\n\r\n`,
    'latin1',
  );
}

// Reply (Latin-1): "HDS/1.0 200 OK\nDevice-Name=IPCAM\nUID=...\nIP=...\nMAC=...". Ignore datagrams without UID=.
export function parseReply(buf: Buffer | string): HdsDevice | null {
  const text = Buffer.isBuffer(buf) ? buf.toString('latin1') : String(buf);
  const kv: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const i = line.indexOf('=');
    if (i > 0) kv[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  if (!kv.UID) return null;
  return { uid: kv.UID, ip: kv.IP || '', mac: kv.MAC || '', name: kv['Device-Name'] || '', version: kv['Software-Version'] || '' };
}

const ipToInt = (ip: string): number => ip.split('.').reduce((n, p) => (n * 256 + Number(p)) >>> 0, 0);
const intToIp = (n: number): string => [24, 16, 8, 0].map((s) => (n >>> s) & 255).join('.');

function isPrivate(ip: string): boolean {
  const [a, b] = ip.split('.').map(Number);
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

export function prefixFromNetmask(mask: string): number {
  return ipToInt(mask).toString(2).replace(/0/g, '').length;
}

export function broadcastFor(ip: string, prefix: number): string {
  const hostBits = 32 - prefix;
  const hostMask = hostBits >= 32 ? 0xffffffff : (2 ** hostBits - 1) >>> 0;
  return intToIp((ipToInt(ip) | hostMask) >>> 0);
}

// Where to send: 255.255.255.255, the exact broadcast of every up private interface,
// and the broadcast for every prefix /24../20 of that address (the real netmask is not known to the camera side).
export function broadcastTargets(interfaces: NodeJS.Dict<os.NetworkInterfaceInfo[]> = os.networkInterfaces()): string[] {
  const out = new Set(['255.255.255.255']);
  for (const [name, addrs] of Object.entries(interfaces)) {
    if (SKIP_IFACE.test(name)) continue;
    for (const a of addrs || []) {
      if (a.family !== 'IPv4' || a.internal || !isPrivate(a.address)) continue;
      const prefix = prefixFromNetmask(a.netmask);
      if (prefix < 8 || prefix > 30) continue;
      out.add(broadcastFor(a.address, prefix));
      for (let p = 24; p >= 20; p--) out.add(broadcastFor(a.address, p));
    }
  }
  return [...out];
}

// One search window. Resolves with unique devices (by UID); stops early when wantUid appears.
export interface SearchOptions {
  wantUid?: string;
  durationMs?: number;
  resendMs?: number;
  targets?: string[];
  createSocket?: () => dgram.Socket;
}

export function searchRound({ wantUid, durationMs = 5000, resendMs = 1000, targets = broadcastTargets(), createSocket = () => dgram.createSocket({ type: 'udp4', reuseAddr: true }) }: SearchOptions = {}): Promise<HdsDevice[]> {
  return new Promise((resolve) => {
    const found = new Map<string, HdsDevice>();
    let sock: dgram.Socket;
    let timer: NodeJS.Timeout | undefined;
    let resend: NodeJS.Timeout | undefined;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      clearInterval(resend);
      try { sock.close(); } catch { /* already closed */ }
      resolve([...found.values()]);
    };
    try {
      sock = createSocket();
    } catch {
      resolve([]);
      return;
    }
    sock.on('error', finish);
    sock.on('message', (msg) => {
      const dev = parseReply(msg);
      if (!dev) return;
      if (!found.has(dev.uid)) found.set(dev.uid, dev);
      if (wantUid && dev.uid === wantUid) finish();
    });
    const send = () => {
      const req = buildSearch();
      for (const t of targets) sock.send(req, HDS_PORT, t, () => {});
    };
    sock.bind(HDS_PORT, () => {
      try { sock.setBroadcast(true); } catch { /* ignore */ }
      send();
      resend = setInterval(send, resendMs);
      timer = setTimeout(finish, durationMs);
    });
  });
}

// Repeated rounds until the camera (wantUid) answers or the window ends. An empty round is not a failure.
export interface FindOptions {
  wantUid?: string;
  totalMs?: number;
  roundMs?: number;
  gapMs?: number;
  onRound?: (info: { round: number }) => void;
  round?: (opts: SearchOptions) => Promise<HdsDevice[]>;
  shouldStop?: () => boolean;
}

export async function findCamera({ wantUid, totalMs = 90000, roundMs = 5000, gapMs = 1500, onRound, round = searchRound, shouldStop = () => false }: FindOptions = {}): Promise<{ device: HdsDevice | null; rounds: number }> {
  const deadline = Date.now() + totalMs;
  let n = 0;
  while (Date.now() < deadline && !shouldStop()) {
    n += 1;
    if (onRound) onRound({ round: n });
    const devices = await round({ wantUid, durationMs: Math.min(roundMs, Math.max(500, deadline - Date.now())) });
    const hit = wantUid ? devices.find((d) => d.uid === wantUid) : devices[0];
    if (hit) return { device: hit, rounds: n };
    await new Promise((r) => setTimeout(r, gapMs));
  }
  return { device: null, rounds: n };
}

