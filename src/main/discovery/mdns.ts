import { Bonjour } from 'bonjour-service';

const TYPES = ['rtsp', 'onvif', 'http'];
const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

export async function browseMdns(ms = 3000): Promise<Array<{ ip: string; name: string }>> {
  const bonjour = new Bonjour();
  const found = new Map<string, { ip: string; name: string }>();
  try {
    const browsers = TYPES.map((type) =>
      bonjour.find({ type }, (svc) => {
        const ip = (svc.addresses || []).find((a: string) => IPV4.test(a));
        if (ip && !found.has(ip)) found.set(ip, { ip, name: svc.name });
      }),
    );
    await new Promise((r) => setTimeout(r, ms));
    browsers.forEach((b) => b.stop());
  } finally {
    bonjour.destroy();
  }
  return [...found.values()];
}

