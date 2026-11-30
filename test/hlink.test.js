const test = require('node:test');
const assert = require('node:assert');
const H = require('../src/renderer/hlink.js');

const te = new TextEncoder();
const td = new TextDecoder();

test('isAdvertName matches HLINK exactly, trimmed and case-insensitive', () => {
  assert.ok(H.isAdvertName('HLINK'));
  assert.ok(H.isAdvertName(' hlink '));
  assert.ok(!H.isAdvertName('HLINK2'));
  assert.ok(!H.isAdvertName(''));
  assert.ok(!H.isAdvertName(undefined));
});

test('uidFromRaw strips the _2 suffix', () => {
  assert.strictEqual(H.uidFromRaw('SSAU-480318-ADAFC_2'), 'SSAU-480318-ADAFC');
  assert.strictEqual(H.uidFromRaw(''), '');
});

test('buildCredsPayload is " $" + JSON + FD FE with s/p/l/t/d', () => {
  const p = H.buildCredsPayload('PW_Fam', 'pa"ss');
  assert.deepStrictEqual([...p.slice(0, 2)], [0x20, 0x24]);
  assert.deepStrictEqual([...p.slice(-2)], [0xfd, 0xfe]);
  const json = td.decode(p.slice(2, -2));
  assert.deepStrictEqual(JSON.parse(json), { s: 'PW_Fam', p: 'pa"ss', l: 0, t: '0', d: 0 });
});

test('buildCredsPayload rejects an empty ssid and allows an empty password', () => {
  assert.throws(() => H.buildCredsPayload('', 'x'));
  assert.doesNotThrow(() => H.buildCredsPayload('open-net', ''));
});

test('buildCredsPayload counts multi-byte characters in bytes', () => {
  const p = H.buildCredsPayload('Pankaj’s iPhone', 'x');
  const json = td.decode(p.slice(2, -2));
  assert.strictEqual(JSON.parse(json).s, 'Pankaj’s iPhone');
});

test('chunk splits into <=20 byte pieces and rejoins losslessly', () => {
  const p = H.buildCredsPayload('PW_Family', 'secret-password-123');
  const parts = H.chunk(p);
  assert.ok(parts.every((c) => c.length <= 20));
  assert.ok(parts.length > 1);
  const joined = Uint8Array.from(parts.flatMap((c) => [...c]));
  assert.deepStrictEqual([...joined], [...p]);
});

test('normaliseRssi handles positive, negative dBm and junk', () => {
  assert.strictEqual(H.normaliseRssi(70), 70);
  assert.strictEqual(H.normaliseRssi(-60), 40);
  assert.strictEqual(H.normaliseRssi(-150), 0);
  assert.strictEqual(H.normaliseRssi(undefined), 50);
});

test('parseScanList: "ok" idle value is null (not yet), list is parsed and sorted', () => {
  assert.strictEqual(H.parseScanList('{"slt":"ok"}'), null);
  assert.strictEqual(H.parseScanList('{"slt":[{"s":"A'), null);
  const l = H.parseScanList('{"slt":[{"s":"weak","r":34},{"s":"","r":90},{"s":"strong","r":70},{"s":"noRssi"}]}');
  assert.deepStrictEqual(l.map((x) => x.ssid), ['strong', 'noRssi', 'weak']);
  assert.strictEqual(l.find((x) => x.ssid === 'noRssi').strength, 50);
});

test('assembler reassembles S ... E framing across 20-byte fragments', () => {
  const doc = '{"slt":[{"s":"PW_Family","r":70},{"s":"Other","r":34}]}';
  const bytes = te.encode(doc);
  const a = H.createListAssembler();
  assert.strictEqual(a.push(te.encode('{"slt":"S"}')), null);
  for (const c of H.chunk(bytes, 20)) assert.strictEqual(a.push(c), null);
  const list = a.push(te.encode(`{"slt":"E","L":${bytes.length}}`));
  assert.deepStrictEqual(list.map((x) => x.ssid), ['PW_Family', 'Other']);
});

test('assembler keeps a multi-byte char that straddles two notifications', () => {
  const doc = '{"slt":[{"s":"Pankaj’s iPhone","r":60}]}';
  const bytes = te.encode(doc);
  const a = H.createListAssembler();
  a.push(te.encode('{"slt":"S"}'));
  // split inside the 3-byte character
  const cut = bytes.indexOf(0xe2) + 1;
  a.push(bytes.slice(0, cut));
  a.push(bytes.slice(cut));
  const list = a.push(te.encode(`{"slt":"E","L":${bytes.length}}`));
  assert.strictEqual(list[0].ssid, 'Pankaj’s iPhone');
});

test('assembler discards a list when bytes < L (lost notification)', () => {
  const a = H.createListAssembler();
  a.push(te.encode('{"slt":"S"}'));
  a.push(te.encode('{"slt":[{"s":"A","r":1}'));
  assert.strictEqual(a.push(te.encode('{"slt":"E","L":999}')), null);
});

test('assembler parses a short unframed list that arrives whole', () => {
  const a = H.createListAssembler();
  const l = a.push(te.encode('{"slt":[{"s":"Solo","r":55}]}'));
  assert.strictEqual(l[0].ssid, 'Solo');
});

test('parseAck accepts wifimsg/state ok, rejects the idle slt ok value', () => {
  assert.ok(H.parseAck('{"wifimsg":"ok"}'));
  assert.ok(H.parseAck('{"state":"ok"}'));
  assert.ok(H.parseAck('ok'));
  assert.ok(!H.parseAck('{"slt":"ok"}'));
  assert.ok(!H.parseAck('{"wifimsg":"fail"}'));
});
