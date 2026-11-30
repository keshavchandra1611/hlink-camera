import dgram from 'node:dgram';
import crypto from 'node:crypto';
import { localSubnets } from './subnet';

const MULTICAST_ADDR = '239.255.255.250';
const PORT = 3702;

export function buildProbe(messageId: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<e:Envelope xmlns:e="http://www.w3.org/2003/05/soap-envelope" xmlns:w="http://schemas.xmlsoap.org/ws/2004/08/addressing" xmlns:d="http://schemas.xmlsoap.org/ws/2005/04/discovery" xmlns:dn="http://www.onvif.org/ver10/network/wsdl">
<e:Header>
<w:MessageID>${messageId}</w:MessageID>
<w:To e:mustUnderstand="true">urn:schemas-xmlsoap-org:ws:2005:04:discovery</w:To>
<w:Action e:mustUnderstand="true">http://schemas.xmlsoap.org/ws/2005/04/discovery/Probe</w:Action>
</e:Header>
<e:Body><d:Probe><d:Types>dn:NetworkVideoTransmitter</d:Types></d:Probe></e:Body>
</e:Envelope>`;
}

export function parseXAddrs(xml: string): string[] {
  const m = /<(?:\w+:)?XAddrs>([^<]*)</.exec(xml);
  return m ? m[1].trim().split(/\s+/).filter(Boolean) : [];
}

export function probeOnvif(ms = 3000): Promise<Array<{ ip: string; xaddrs: string[] }>> {
  return new Promise((resolve, reject) => {
    const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    const found = new Map<string, { ip: string; xaddrs: string[] }>();
    let timer: NodeJS.Timeout | undefined;
    const finish = () => {
      clearTimeout(timer);
      try { socket.close(); } catch { /* already closed */ }
      resolve([...found.values()]);
    };
    socket.on('error', (err) => {
      clearTimeout(timer);
      try { socket.close(); } catch { /* ignore */ }
      reject(err);
    });
    socket.on('message', (msg, rinfo) => {
      const xaddrs = parseXAddrs(msg.toString('utf8'));
      if (!found.has(rinfo.address)) found.set(rinfo.address, { ip: rinfo.address, xaddrs });
    });
    socket.bind(0, () => {
      const probe = Buffer.from(buildProbe(`uuid:${crypto.randomUUID()}`));
      const ifaces = localSubnets();
      for (const { ip } of ifaces.length ? ifaces : [{ ip: undefined as string | undefined }]) {
        try {
          if (ip) socket.setMulticastInterface(ip);
          socket.send(probe, PORT, MULTICAST_ADDR, () => {});
        } catch { /* interface cannot multicast */ }
      }
      timer = setTimeout(finish, ms);
    });
  });
}

