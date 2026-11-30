import test from 'node:test';
import assert from 'node:assert';
import { parseVars, parseVideo, buildSetVenc, buildSetVideo, createCameraApi, isJpeg, SNAPSHOT_PATHS, rangesForModel, parseImage, buildSetImage, buildSetInfrared, parseDetection, buildSetDetection } from '../src/main/camera/api';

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
  assert.throws(() => buildSetVenc(1, { ...ok, bps: '1000; rm' } as any), /bit rate/);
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

const IMAGE = `var display_mode="1";
var brightness="50";
var saturation="100";
var sharpness="65";
var contrast="50";
var hue="50";
var wdr="off";
var wdrvalue="15";
var flip="on";
var mirror="on";
var model="C6F0SoZ3N0PpL2";
var infraredstat="auto";
`;

test('rangesForModel follows the camera page: default, h and k models', () => {
  assert.deepStrictEqual(rangesForModel('C6F0SoZ3N0PpL2').saturation, [0, 255]);
  assert.deepStrictEqual(rangesForModel('C6F0SoZ3N0PpL2').brightness, [0, 100]);
  assert.deepStrictEqual(rangesForModel('C6F0ShZ3N0PpL2').brightness, [0, 6]);
  assert.deepStrictEqual(rangesForModel('C6F0SkZ3N0PpL2').contrast, [0, 255]);
  assert.deepStrictEqual(rangesForModel('').sharpness, [0, 100]);
});

test('parseImage reads numbers, on/off flags and the night light', () => {
  const img = parseImage(parseVars(IMAGE));
  assert.strictEqual(img.brightness, 50);
  assert.strictEqual(img.saturation, 100);
  assert.strictEqual(img.flip, true);
  assert.strictEqual(img.mirror, true);
  assert.strictEqual(img.wdr, false);
  assert.strictEqual(img.wdrvalue, 15);
  assert.strictEqual(img.imageType, 1);
  assert.strictEqual(img.infrared, 'auto');
});

test('buildSetImage builds the setimageattr query the camera page sends and validates ranges', () => {
  const ranges = rangesForModel('C6F0SoZ3N0PpL2');
  const img = parseImage(parseVars(IMAGE));
  assert.strictEqual(
    buildSetImage(img, ranges),
    'cmd=setimageattr&-image_type=1&-brightness=50&-contrast=50&-saturation=100&-sharpness=65&-hue=50&-flip=on&-mirror=on&-wdr=off&-wdrvalue=15',
  );
  assert.throws(() => buildSetImage({ ...img, brightness: 101 }, ranges), /Brightness/);
  assert.throws(() => buildSetImage({ ...img, saturation: 256 }, ranges), /Saturation/);
  assert.doesNotThrow(() => buildSetImage({ ...img, saturation: 255 }, ranges));
  assert.throws(() => buildSetImage({ ...img, hue: -1 }, ranges), /Hue/);
  assert.throws(() => buildSetImage({ ...img, imageType: 2 }, ranges), /profile/);
  assert.throws(() => buildSetImage({ ...img, wdrvalue: NaN }, ranges), /WDR/);
});

test('buildSetInfrared accepts only auto, open, close', () => {
  assert.strictEqual(buildSetInfrared('open'), 'cmd=setinfrared&-infraredstat=open');
  assert.throws(() => buildSetInfrared('on' as any), /Night light/);
});

test('detection: parse and build match the camera page (smd_gthresh, smd_rect)', () => {
  const d = parseDetection(parseVars('var smd_enable="1";var smd_type="0";var smd_rect="1";var smd_gthresh="34";'));
  assert.deepStrictEqual(d, { enabled: true, type: 'human', showBox: true, sensitivity: 34 });
  assert.strictEqual(buildSetDetection(d), 'cmd=setsmdattr&-smd_enable=1&-smd_type=0&-smd_gthresh=34&-smd_rect=1');
  assert.strictEqual(buildSetDetection({ ...d, type: 'car', enabled: false, showBox: false }), 'cmd=setsmdattr&-smd_enable=0&-smd_type=1&-smd_gthresh=34&-smd_rect=0');
  assert.throws(() => buildSetDetection({ ...d, sensitivity: 0 }), /sensitivity/);
  assert.throws(() => buildSetDetection({ ...d, sensitivity: 101 }), /sensitivity/);
});

test('api getImage / setImage: reads once, writes picture, and only changes the night light when it differs', async () => {
  const urls: string[] = [];
  const api = createCameraApi({
    fetchImpl: async (url) => { urls.push(url); return { status: 200, ok: true, text: async () => (url.includes('cmd=getimageattr') ? IMAGE : '[Succeed]') }; },
  });
  const got = await api.getImage('10.0.0.5', { user: 'admin', pass: 'x' });
  assert.strictEqual(got.model, 'C6F0SoZ3N0PpL2');
  assert.deepStrictEqual(got.ranges.saturation, [0, 255]);

  urls.length = 0;
  await api.setImage('10.0.0.5', { ...got.image, flip: false }, { user: 'admin', pass: 'x' });
  assert.ok(urls.some((u) => u.includes('cmd=setimageattr') && u.includes('-flip=off')));
  assert.ok(!urls.some((u) => u.includes('cmd=setinfrared')), 'night light unchanged: no call');

  urls.length = 0;
  await api.setImage('10.0.0.5', { ...got.image, infrared: 'open' }, { user: 'admin', pass: 'x' });
  assert.ok(urls.some((u) => u.includes('cmd=setinfrared&-infraredstat=open')));
});

const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 0xff, 0xd9]);
const bufOf = (u8: Uint8Array): ArrayBuffer => Uint8Array.from(u8).buffer as ArrayBuffer;

test('isJpeg accepts a complete JPEG and rejects HTML, empty and cut-off files', () => {
  assert.strictEqual(isJpeg(JPEG), true);
  assert.strictEqual(isJpeg(new TextEncoder().encode('<html>Login</html>')), false);
  assert.strictEqual(isJpeg(new Uint8Array(0)), false);
  assert.strictEqual(isJpeg(JPEG.slice(0, 8)), false, 'cut off before the end marker');
});

test('snapshot fetches the picture with the camera login and returns the bytes', async () => {
  const seen: Array<{ url: string; auth: string }> = [];
  const api = createCameraApi({
    fetchImpl: async (url, init) => { seen.push({ url, auth: init.headers.Authorization }); return { status: 200, ok: true, text: async () => '', arrayBuffer: async () => bufOf(JPEG) }; },
  });
  const out = await api.snapshot('10.0.0.5', { user: 'admin', pass: 'x' });
  assert.deepStrictEqual(Array.from(out), Array.from(JPEG));
  assert.strictEqual(seen[0].url, 'http://10.0.0.5/tmpfs/auto.jpg');
  assert.strictEqual(seen[0].auth, `Basic ${Buffer.from('admin:x').toString('base64')}`);
});

test('snapshot falls back to the second address on 404, and says so when none exist', async () => {
  const urls: string[] = [];
  const only2nd = createCameraApi({
    fetchImpl: async (url) => { urls.push(url); return url.endsWith('snap.jpg') ? { status: 200, ok: true, text: async () => '', arrayBuffer: async () => bufOf(JPEG) } : { status: 404, ok: false, text: async () => '' }; },
  });
  assert.strictEqual((await only2nd.snapshot('10.0.0.5')).length, JPEG.length);
  assert.deepStrictEqual(urls.map((u) => u.slice('http://10.0.0.5'.length)), SNAPSHOT_PATHS);
  const none = createCameraApi({ fetchImpl: async () => ({ status: 404, ok: false, text: async () => '' }) });
  await assert.rejects(() => none.snapshot('10.0.0.5'), /does not offer snapshots/);
});

test('snapshot reports a bad login, a bad IP and a non-picture reply clearly', async () => {
  const denied = createCameraApi({ fetchImpl: async () => ({ status: 401, ok: false, text: async () => '' }) });
  await assert.rejects(() => denied.snapshot('10.0.0.5'), /\(401\)/);
  await assert.rejects(() => denied.snapshot('not-an-ip'), /No camera IP/);
  const html = createCameraApi({ fetchImpl: async () => ({ status: 200, ok: true, text: async () => '', arrayBuffer: async () => bufOf(new TextEncoder().encode('<html>Login error</html>')) }) });
  await assert.rejects(() => html.snapshot('10.0.0.5'), /complete picture/);
});
