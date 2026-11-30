import test from 'node:test';
import assert from 'node:assert';
import { buildSearch, parseReply, broadcastTargets, broadcastFor, prefixFromNetmask, findCamera } from '../src/main/discovery/hds';

test('buildSearch is the exact HDS request', () => {
  const s = buildSearch('abc').toString('latin1');
  assert.strictEqual(s, 'SEARCH * HDS/1.0\r\nCSeq:1\r\nClient-ID:abc\r\nAccept-Type:text/HDP\r\nContent-Length:0\r\n\r\n');
});

test('parseReply reads UID, IP, MAC, name, version', () => {
  const r = parseReply(Buffer.from('HDS/1.0 200 OK\nDevice-Name=IPCAM\nUID=SSAU-285872-CDDAD\nIP=172.18.59.216\nMASK=255.255.255.0\nMAC=14:0A:02:BA:B5:FD\nGateway=172.18.56.1\nSoftware-Version=V35.1\n', 'latin1'));
  assert.deepStrictEqual(r, { uid: 'SSAU-285872-CDDAD', ip: '172.18.59.216', mac: '14:0A:02:BA:B5:FD', name: 'IPCAM', version: 'V35.1' });
});

test('parseReply ignores a datagram without UID=', () => {
  assert.strictEqual(parseReply(Buffer.from('Software-Version=V1\nMAC=aa\n')), null);
});

test('prefixFromNetmask and broadcastFor', () => {
  assert.strictEqual(prefixFromNetmask('255.255.248.0'), 21);
  assert.strictEqual(broadcastFor('172.18.61.119', 21), '172.18.63.255');
  assert.strictEqual(broadcastFor('192.168.1.5', 24), '192.168.1.255');
});

test('broadcastTargets includes limited broadcast, exact /21 and the /24../20 guesses; skips VPN/public/loopback', () => {
  const t = broadcastTargets({
    en0: [{ family: 'IPv4', address: '172.18.61.119', netmask: '255.255.248.0', internal: false }],
    utun3: [{ family: 'IPv4', address: '10.9.0.2', netmask: '255.255.255.0', internal: false }],
    en5: [{ family: 'IPv4', address: '8.8.8.8', netmask: '255.255.255.0', internal: false }],
    lo0: [{ family: 'IPv4', address: '127.0.0.1', netmask: '255.0.0.0', internal: true }],
  } as any);
  assert.ok(t.includes('255.255.255.255'));
  assert.ok(t.includes('172.18.63.255')); // exact /21
  assert.ok(t.includes('172.18.61.255')); // /24 guess
  assert.ok(!t.includes('10.9.0.255')); // utun skipped
  assert.ok(!t.some((x) => x.startsWith('8.8.')));
  assert.strictEqual(new Set(t).size, t.length);
});

test('findCamera keeps going through empty rounds and stops when the UID answers', async () => {
  let calls = 0;
  const round = async () => {
    calls += 1;
    return calls < 3 ? [] : [{ uid: 'SSAU-1', ip: '10.0.0.5' }];
  };
  const seen = [];
  const r = await findCamera({ wantUid: 'SSAU-1', totalMs: 5000, gapMs: 1, onRound: (x) => seen.push(x.round), round: round as any });
  assert.strictEqual(r.device.ip, '10.0.0.5');
  assert.strictEqual(r.rounds, 3);
  assert.deepStrictEqual(seen, [1, 2, 3]);
});

test('findCamera returns null device (not a throw) when the window ends', async () => {
  const r = await findCamera({ wantUid: 'X', totalMs: 30, gapMs: 5, roundMs: 10, round: async () => [] });
  assert.strictEqual(r.device, null);
  assert.ok(r.rounds >= 1);
});

test('findCamera can be cancelled with shouldStop', async () => {
  const r = await findCamera({ wantUid: 'X', totalMs: 5000, gapMs: 1, round: async () => [], shouldStop: () => true });
  assert.strictEqual(r.rounds, 0);
});
