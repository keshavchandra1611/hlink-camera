const test = require('node:test');
const assert = require('node:assert');
const { parseVars, parseVideo, buildSetVenc, buildSetVideo, createCameraApi } = require('../src/main/camera/api');

const SAMPLE = `var bps_1="1280";
var fps_1="20";
var gop_1="160";
var brmode_1="1";
var imagegrade_1="1";
var width_1="2560";
var height_1="1440";
var bps_2="384";
var fps_2="20";
var gop_2="160";
var brmode_2="1";
var imagegrade_2="1";
var width_2="640";
var height_2="360";
var videomode="84";
var vinorm="P";
var profile="3";
`;

test('parseVars reads var name="value"; lines', () => {
  const v = parseVars(SAMPLE);
  assert.strictEqual(v.bps_1, '1280');
  assert.strictEqual(v.vinorm, 'P');
});

test('parseVideo builds the two streams from the camera reply', () => {
  const v = parseVideo(parseVars(SAMPLE));
  assert.deepStrictEqual(v.stream1, { chn: 11, width: 2560, height: 1440, bps: 1280, fps: 20, gop: 160, brmode: 1, imagegrade: 1 });
  assert.strictEqual(v.stream2.chn, 12);
  assert.strictEqual(v.stream2.width, 640);
  assert.strictEqual(v.profile, 3);
  assert.strictEqual(v.videomode, '84');
});

test('buildSetVenc builds the exact setvencattr query', () => {
  assert.strictEqual(
    buildSetVenc(1, { bps: 3000, fps: 20, gop: 20, brmode: 1, imagegrade: 1 }),
    'cmd=setvencattr&-chn=11&-bps=3000&-fps=20&-brmode=1&-gop=20&-imagegrade=1',
  );
  assert.ok(buildSetVenc(2, { bps: 384, fps: 20, gop: 20, brmode: 0, imagegrade: 1 }).includes('-chn=12'));
});

test('buildSetVenc enforces the same limits as the camera page', () => {
  const ok = { bps: 1000, fps: 20, gop: 20, brmode: 1, imagegrade: 1 };
  assert.throws(() => buildSetVenc(1, { ...ok, bps: 7000 }), /bit rate/);
  assert.throws(() => buildSetVenc(2, { ...ok, bps: 3000 }), /bit rate/); // sub stream max 2048
  assert.throws(() => buildSetVenc(1, { ...ok, fps: 25 }), /frame rate/);
  assert.throws(() => buildSetVenc(1, { ...ok, gop: 1 }), /key frame/);
  assert.throws(() => buildSetVenc(1, { ...ok, bps: '1000; rm' }), /bit rate/);
  assert.throws(() => buildSetVenc(1, { ...ok, brmode: 2 }), /CBR/);
  assert.throws(() => buildSetVenc(3, ok), /stream/);
});

test('buildSetVideo keeps videomode and vinorm and validates profile', () => {
  assert.strictEqual(buildSetVideo({ videomode: '84', vinorm: 'P', profile: 2 }), 'cmd=setvideoattr&-videomode=84&-vinorm=P&-profile=2');
  assert.throws(() => buildSetVideo({ videomode: '', vinorm: 'P', profile: 2 }));
  assert.throws(() => buildSetVideo({ videomode: '84', vinorm: 'X', profile: 2 }));
  assert.throws(() => buildSetVideo({ videomode: '84', vinorm: 'P', profile: 9 }));
});

test('api sends Basic auth, reads settings, and maps 401 to a clear message', async () => {
  const seen = [];
  const api = createCameraApi({
    fetchImpl: async (url, opts) => {
      seen.push([url, opts.headers.Authorization]);
      return { status: 200, ok: true, text: async () => SAMPLE };
    },
  });
  const v = await api.getVideo('10.0.0.5', { user: 'admin', pass: 'admin' });
  assert.strictEqual(v.stream1.bps, 1280);
  assert.ok(seen[0][0].startsWith('http://10.0.0.5/cgi-bin/hi3510/param.cgi?cmd=getvencattr'));
  assert.strictEqual(seen[0][1], `Basic ${Buffer.from('admin:admin').toString('base64')}`);

  const bad = createCameraApi({ fetchImpl: async () => ({ status: 401, ok: false, text: async () => '' }) });
  await assert.rejects(() => bad.getVideo('10.0.0.5'), /401/);
});

test('api refuses a non-IP host and a reply with no settings', async () => {
  const api = createCameraApi({ fetchImpl: async () => ({ status: 200, ok: true, text: async () => 'nothing' }) });
  await assert.rejects(() => api.getVideo('evil.example.com/x'), /No camera IP/);
  await assert.rejects(() => api.getVideo('10.0.0.5'), /Unexpected reply/);
});
