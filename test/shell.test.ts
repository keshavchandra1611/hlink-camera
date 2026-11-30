import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';

const root = path.join(__dirname, '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

test('package runs the compiled app and declares build, start, test and dev scripts', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.strictEqual(pkg.main, 'dist/main/main.js');
  assert.ok(pkg.scripts.build.includes('build:main') && pkg.scripts.build.includes('build:renderer'));
  assert.ok(pkg.scripts.start.includes('electron'));
  assert.strictEqual(pkg.scripts.test, 'tsx --test "test/**/*.test.ts"');
  assert.ok(pkg.scripts.dev);
});

test('the window is a React app that mounts into #root', () => {
  const html = read('src/renderer/index.html');
  assert.ok(html.includes('id="root"'));
  assert.ok(html.includes('src="./main.tsx"'));
  assert.ok(html.includes("script-src 'self'"), 'CSP must stay strict');
});

test('the five panels exist as components with their ids', () => {
  const panels: Record<string, string> = {
    'panel-ble': 'BluetoothPanel',
    'panel-wifi': 'WifiSetupPanel',
    'panel-discovery': 'DiscoveryPanel',
    'panel-live': 'LivePanel',
    'panel-settings': 'SettingsPanel',
  };
  for (const [id, file] of Object.entries(panels)) {
    assert.ok(read(`src/renderer/components/${file}.tsx`).includes(`id="${id}"`), `missing ${id} in ${file}`);
  }
});
