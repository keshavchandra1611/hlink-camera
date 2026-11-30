const subnetMod = require('./subnet');
const { sweepPort } = require('./sweep');
const { browseMdns } = require('./mdns');
const { probeOnvif } = require('./onvif');
const { searchRound } = require('./hds');

const RTSP_PORT = 554;

async function defaultSweep(subnets) {
  const hosts = [...new Set(subnets.flatMap((s) => subnetMod.hostsInSubnet(s.ip, s.netmask)))];
  return sweepPort(hosts, RTSP_PORT);
}

async function defaultHds() {
  const devices = await searchRound({ durationMs: 3000 });
  return devices.map((d) => ({ ip: d.ip, name: d.name, uid: d.uid })).filter((d) => d.ip);
}

async function discoverCameras(opts = {}) {
  const getSubnets = opts.localSubnets || subnetMod.localSubnets;
  let subnets;
  try {
    subnets = getSubnets();
  } catch (err) {
    return { cameras: [], error: `Could not read network interfaces: ${err.message}` };
  }
  if (!subnets.length) return { cameras: [], error: 'No network connection found (no active IPv4 interface). Is Wi-Fi on?' };

  const sources = [
    ['rtsp', async () => (await (opts.sweep || defaultSweep)(subnets)).map((ip) => ({ ip }))],
    ['mdns', async () => (opts.mdns || browseMdns)()],
    ['onvif', async () => (opts.onvif || probeOnvif)()],
    ['hds', async () => (opts.hds || defaultHds)()],
  ];
  const results = await Promise.allSettled(sources.map(([, run]) => run()));

  const byIp = new Map();
  const failures = [];
  results.forEach((r, i) => {
    const source = sources[i][0];
    if (r.status === 'rejected') {
      failures.push(`${source}: ${r.reason && r.reason.message ? r.reason.message : r.reason}`);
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
    }
  });
  const cameras = [...byIp.values()].sort((a, b) => a.ip.localeCompare(b.ip, undefined, { numeric: true }));
  const out = { cameras };
  if (!cameras.length && failures.length) out.error = failures.join('; ');
  return out;
}

module.exports = { discoverCameras };
