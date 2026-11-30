const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');

test('package declares main, start and test scripts', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.strictEqual(pkg.main, 'src/main/main.js');
  assert.strictEqual(pkg.scripts.start, 'electron .');
  assert.strictEqual(pkg.scripts.test, 'node --test "test/**/*.test.js"');
});

test('index.html has the four panels', () => {
  const html = fs.readFileSync(path.join(root, 'src/renderer/index.html'), 'utf8');
  for (const id of ['panel-ble', 'panel-wifi', 'panel-discovery', 'panel-live']) {
    assert.ok(html.includes(`id="${id}"`), `missing ${id}`);
  }
});
