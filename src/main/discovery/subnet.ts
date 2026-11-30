import os from 'node:os';

export interface Subnet { ip: string; netmask: string }

function toInt(ip: string): number | null {
  const parts = String(ip).split('.');
  if (parts.length !== 4) return null;
  let n = 0;
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p) || Number(p) > 255) return null;
    n = n * 256 + Number(p);
  }
  return n;
}

function toIp(n: number): string {
  return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
}

// All usable hosts in ip/netmask, excluding network, broadcast and own ip.
// If the subnet is larger than `cap`, a window of `cap` addresses around own ip is used.
export function hostsInSubnet(ip: string, netmask: string, cap = 1024): string[] {
  const addr = toInt(ip);
  const mask = toInt(netmask);
  if (addr === null || mask === null) return [];
  const network = (addr & mask) >>> 0;
  const broadcast = (network | (~mask >>> 0)) >>> 0;
  let first = network + 1;
  let last = broadcast - 1;
  if (last < first) return [];
  if (last - first + 1 > cap) {
    // window of cap+1 addresses (one slot is spent on own ip) centred on own ip
    const span = cap + 1;
    let start = Math.max(first, addr - Math.floor(span / 2));
    if (start + span - 1 > last) start = last - span + 1;
    first = start;
    last = start + span - 1;
  }
  const out: string[] = [];
  for (let n = first; n <= last && out.length < cap; n++) {
    if (n !== addr) out.push(toIp(n));
  }
  return out;
}

export function localSubnets(): Subnet[] {
  const out: Subnet[] = [];
  for (const addrs of Object.values(os.networkInterfaces())) {
    for (const a of addrs || []) {
      if (a.family === 'IPv4' && !a.internal) out.push({ ip: a.address, netmask: a.netmask });
    }
  }
  return out;
}

