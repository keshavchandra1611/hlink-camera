import * as subnetMod from './subnet';
import { sweepPort } from './sweep';
import { browseMdns } from './mdns';
import { probeOnvif } from './onvif';
import { searchRound } from './hds';
import type { DiscoveredCamera, DiscoveryResult } from '../../shared/types';

interface Found { ip: string; name?: string; uid?: string; mac?: string }

export interface DiscoverOptions {
  localSubnets?: () => subnetMod.Subnet[];
  sweep?: (subnets: subnetMod.Subnet[]) => Promise<string[]>;
  mdns?: () => Promise<Found[]>;
  onvif?: () => Promise<Found[]>;
  hds?: () => Promise<Found[]>;
}

const RTSP_PORT = 554;

async function defaultSweep(subnets: subnetMod.Subnet[]): Promise<string[]> {
  const hosts = [...new Set(subnets.flatMap((s) => subnetMod.hostsInSubnet(s.ip, s.netmask)))];
  return sweepPort(hosts, RTSP_PORT);
}

async function defaultHds(): Promise<Found[]> {
  const devices = await searchRound({ durationMs: 3000 });
  return devices.map((d) => ({ ip: d.ip, name: d.name, uid: d.uid, mac: d.mac })).filter((d) => d.ip);
}

export async function discoverCameras(opts: DiscoverOptions = {}): Promise<DiscoveryResult> {
  const getSubnets = opts.localSubnets || subnetMod.localSubnets;
  let subnets: subnetMod.Subnet[];
  try {
    subnets = getSubnets();
  } catch (err) {
    return { cameras: [], error: `Could not read network interfaces: ${(err as Error).message}` };
  }
  if (!subnets.length) return { cameras: [], error: 'No network connection found (no active IPv4 interface). Is Wi-Fi on?' };

  const sources: Array<[string, () => Promise<Found[]>]> = [
    ['rtsp', async () => (await (opts.sweep || defaultSweep)(subnets)).map((ip) => ({ ip }))],
    ['mdns', async () => (opts.mdns || browseMdns)()],
    ['onvif', async () => (opts.onvif || probeOnvif)()],
    ['hds', async () => (opts.hds || defaultHds)()],
  ];
  const results = await Promise.allSettled(sources.map(([, run]) => run()));

  const byIp = new Map<string, DiscoveredCamera>();
  const failures: string[] = [];
  results.forEach((r, i) => {
    const source = sources[i][0];
    if (r.status === 'rejected') {
      failures.push(`${source}: ${r.reason && (r.reason as Error).message ? (r.reason as Error).message : r.reason}`);
      return;
    }
    for (const item of r.value || []) {
      let cam = byIp.get(item.ip);
      if (!cam) {
        cam = { ip: item.ip, sources: [] };
        byIp.set(item.ip, cam);
      }
      if (!cam.sources.includes(source)) cam.sources.push(source);
      if (item.name && !cam.name) cam.name = item.name;
      if (item.uid && !cam.uid) cam.uid = item.uid;
      if (item.mac && !cam.mac) cam.mac = item.mac;
    }
  });
  const cameras = [...byIp.values()].sort((a, b) => a.ip.localeCompare(b.ip, undefined, { numeric: true }));
  const out: DiscoveryResult = { cameras };
  if (!cameras.length && failures.length) out.error = failures.join('; ');
  return out;
}

