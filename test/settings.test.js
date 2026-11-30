const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createSettings } = require('../src/main/settings');

const fakeSafeStorage = {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from(s, 'utf8'),
  decryptString: (b) => Buffer.from(b).toString('utf8'),
};
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'settings-'));

test('set then get returns value after re-creating store', () => {
  const dir = tmp();
  createSettings({ dir, safeStorage: fakeSafeStorage }).set('lastCameraIp', '10.0.0.5');
  const again = createSettings({ dir, safeStorage: fakeSafeStorage });
  assert.strictEqual(again.get('lastCameraIp'), '10.0.0.5');
  assert.strictEqual(again.get('missing'), undefined);
});

test('credentials are not stored in plain text in settings.json', () => {
  const dir = tmp();
  const s = createSettings({ dir, safeStorage: fakeSafeStorage });
  s.setCredentials('admin', 'hunter2-secret');
  const text = fs.readFileSync(path.join(dir, 'settings.json'), 'utf8');
  assert.ok(!text.includes('hunter2-secret'));
  assert.deepStrictEqual(createSettings({ dir, safeStorage: fakeSafeStorage }).getCredentials(), { user: 'admin', pass: 'hunter2-secret' });
});

test('getCredentials returns null when unset', () => {
  assert.strictEqual(createSettings({ dir: tmp(), safeStorage: fakeSafeStorage }).getCredentials(), null);
});

test('setCredentials refuses when encryption is unavailable', () => {
  const s = createSettings({ dir: tmp(), safeStorage: { ...fakeSafeStorage, isEncryptionAvailable: () => false } });
  assert.throws(() => s.setCredentials('a', 'b'), /encryption/i);
});

test('corrupt settings file is treated as empty', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'settings.json'), '{not json');
  assert.strictEqual(createSettings({ dir, safeStorage: fakeSafeStorage }).get('x'), undefined);
});

test('clear forgets values and credentials, and is safe to call twice', () => {
  const dir = tmp();
  const s = createSettings({ dir, safeStorage: fakeSafeStorage });
  s.set('lastCameraIp', '10.0.0.5');
  s.setCredentials('admin', 'pw');
  s.clear();
  assert.strictEqual(s.get('lastCameraIp'), undefined);
  assert.strictEqual(s.getCredentials(), null);
  assert.ok(!fs.existsSync(path.join(dir, 'settings.json')));
  assert.doesNotThrow(() => s.clear());
});
