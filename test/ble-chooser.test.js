const test = require('node:test');
const assert = require('node:assert');
const { createBleChooser } = require('../src/main/ble-chooser');

const evt = () => ({ prevented: false, preventDefault() { this.prevented = true; } });

test('dedupes devices by id', () => {
  const c = createBleChooser();
  c.onSelect(evt(), [{ deviceId: 'a', deviceName: 'A' }, { deviceId: 'b', deviceName: 'B' }], () => {});
  c.onSelect(evt(), [{ deviceId: 'a', deviceName: 'A' }, { deviceId: 'a', deviceName: 'A' }], () => {});
  assert.deepStrictEqual(c.list().map((d) => d.deviceId).sort(), ['a', 'b']);
});

test('onSelect prevents the default (so Electron waits for the callback)', () => {
  const e = evt();
  createBleChooser().onSelect(e, [], () => {});
  assert.ok(e.prevented);
});

test('choose calls the stored callback with that id', () => {
  const c = createBleChooser();
  const calls = [];
  c.onSelect(evt(), [{ deviceId: 'a', deviceName: 'A' }], (id) => calls.push(id));
  assert.strictEqual(c.choose('a'), true);
  assert.deepStrictEqual(calls, ['a']);
  assert.deepStrictEqual(c.list(), []);
});

test('cancel calls callback with empty string', () => {
  const c = createBleChooser();
  const calls = [];
  c.onSelect(evt(), [{ deviceId: 'a' }], (id) => calls.push(id));
  c.cancel();
  assert.deepStrictEqual(calls, ['']);
  c.cancel(); // safe twice
  assert.deepStrictEqual(calls, ['']);
});

test('choose with unknown id is ignored', () => {
  const c = createBleChooser();
  const calls = [];
  c.onSelect(evt(), [{ deviceId: 'a' }], (id) => calls.push(id));
  assert.strictEqual(c.choose('zzz'), false);
  assert.deepStrictEqual(calls, []);
  assert.strictEqual(c.list().length, 1);
});

test('a later advertisement without a name does not erase a known name', () => {
  const c = createBleChooser();
  c.onSelect({ preventDefault() {} }, [{ deviceId: 'a', deviceName: 'HLINK' }], () => {});
  c.onSelect({ preventDefault() {} }, [{ deviceId: 'a', deviceName: '' }], () => {});
  assert.strictEqual(c.list()[0].deviceName, 'HLINK');
});
