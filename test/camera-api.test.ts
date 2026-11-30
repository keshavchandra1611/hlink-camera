import test from 'node:test';
import assert from 'node:assert';
import { parseVars, parseVideo, buildSetVenc, buildSetVideo, createCameraApi, isJpeg, SNAPSHOT_PATHS, formatClock, parseTime, wallClock, buildSetTime, validatePassword, buildSetUser, hasAccount, rangesForModel, parseImage, buildSetImage, buildSetInfrared, parseDetection, buildSetDetection } from '../src/main/camera/api';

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

const TIME = `var time="20261130171453";
var timeZone="Asia/Calcutta";
var dstmode="off";
var ntpenable="0";
var ntpserver="pool.ntp.org";
var ntpinterval="6";
`;
const ZONE = { timezone: 'Asia/Calcutta', dst: false, ntpEnabled: false, ntpServer: 'pool.ntp.org', ntpIntervalHours: 6 };

test('formatClock turns 14 digits into a readable time and rejects anything else', () => {
  assert.strictEqual(formatClock('20261130171453'), '2026-11-30 17:14:53');
  assert.strictEqual(formatClock(''), '');
  assert.strictEqual(formatClock('2026'), '');
});

test('parseTime reads zone, daylight saving and internet time, whatever the capitalisation', () => {
  const t = parseTime(parseVars(TIME));
  assert.strictEqual(t.clock, '2026-11-30 17:14:53');
  assert.deepStrictEqual(t.settings, ZONE);
  const lower = parseTime(parseVars('var timezone="Asia/Tokyo";var dstmode="on";var ntpenable="1";var ntpserver="time.google.com";var ntpinterval="99";'));
  assert.deepStrictEqual(lower.settings, { timezone: 'Asia/Tokyo', dst: true, ntpEnabled: true, ntpServer: 'time.google.com', ntpIntervalHours: 1 });
});

test('wallClock shows the same moment in the chosen time zone, in the camera format', () => {
  const moment = new Date('2026-11-30T12:14:53Z');
  assert.strictEqual(wallClock('Asia/Calcutta', moment), '2026.11.30.17.44.53');
  assert.strictEqual(wallClock('Asia/Tokyo', moment), '2026.11.30.21.14.53');
  assert.strictEqual(wallClock('America/Los_Angeles', moment), '2026.11.30.04.14.53');
  assert.strictEqual(wallClock('Asia/Calcutta', new Date('2026-12-31T23:59:59Z')), '2027.01.01.05.29.59', 'rolls over into the next year');
  assert.throws(() => wallClock('Not/AZone', moment), /does not know the time zone/);
});

test('buildSetTime builds the two requests the camera page sends', () => {
  assert.strictEqual(buildSetTime(ZONE), 'cmd=setservertime&-timezone=Asia%2FCalcutta&-dstmode=off&cmd=setntpattr&-ntpenable=0');
  assert.strictEqual(
    buildSetTime({ ...ZONE, ntpEnabled: true, dst: true }),
    'cmd=setntpattr&-ntpenable=1&-ntpserver=pool.ntp.org&-ntpinterval=6&cmd=setservertime&-timezone=Asia%2FCalcutta&-dstmode=on',
  );
  assert.strictEqual(
    buildSetTime(ZONE, '2026.11.30.17.44.53'),
    'cmd=setservertime&-time=2026.11.30.17.44.53&-timezone=Asia%2FCalcutta&-dstmode=off&cmd=setntpattr&-ntpenable=0',
  );
});

test('buildSetTime refuses unknown zones, bad servers, bad intervals and a hand-set clock with internet time on', () => {
  assert.throws(() => buildSetTime({ ...ZONE, timezone: 'Mars/Olympus' }), /time zones in the list/);
  assert.throws(() => buildSetTime({ ...ZONE, ntpEnabled: true, ntpServer: 'bad host!' }), /host name/);
  assert.throws(() => buildSetTime({ ...ZONE, ntpEnabled: true, ntpIntervalHours: 0 }), /1 to 24/);
  assert.throws(() => buildSetTime({ ...ZONE, ntpEnabled: true }, '2026.11.30.17.44.53'), /internet time off/);
  assert.doesNotThrow(() => buildSetTime({ ...ZONE, ntpServer: 'bad host!' }), 'server is ignored while internet time is off');
});

test('password rules and the setuserattr request', () => {
  for (const ok of ['Sample@1234', 'abc123', 'A.b_c-d!e$f*g,h']) assert.doesNotThrow(() => validatePassword(ok), ok);
  for (const bad of ['short', 'has space1', 'pa%ss1234', 'a&b=c1234', 'quote\'s123', 'x'.repeat(33), '', 'ünïcode1']) assert.throws(() => validatePassword(bad), /New password must be/, bad);
  assert.strictEqual(buildSetUser('admin', 'Sample@1234'), 'cmd=setuserattr&-at_username=admin&-at_newname=admin&-at_password=Sample%401234');
  assert.throws(() => buildSetUser('ad min', 'Sample@1234'), /username/);
});

test('hasAccount looks for the login name among the camera accounts', () => {
  const v = parseVars('var at_username0="admin";var at_username1="user";var at_username2="guest";');
  assert.strictEqual(hasAccount(v, 'admin'), true);
  assert.strictEqual(hasAccount(v, 'guest'), true);
  assert.strictEqual(hasAccount(v, 'root'), false);
});

// A pretend camera: knows one password, answers a failed login with the 200 "error" page like the real one does.
function pretendCamera(opts: { password: string; storeAs?: (sent: string) => string; ignoreChange?: boolean }) {
  const state = { password: opts.password, calls: [] as string[] };
  const fetchImpl = async (url: string, init: { headers: Record<string, string> }) => {
    const [user, pass] = Buffer.from(init.headers.Authorization.split(' ')[1], 'base64').toString().split(/:(.*)/s);
    const query = decodeURIComponent(url.split('?')[1] || '');
    state.calls.push(query.split('&')[0]);
    const text = async () => (pass !== state.password
      ? '<html><body>Error: username or password error,please input again.</body></html>'
      : query.startsWith('cmd=getuserattr') ? 'var at_username0="admin";var at_username1="user";var at_username2="guest";'
      : query.startsWith('cmd=setuserattr') ? (() => { if (!opts.ignoreChange) { const sent = /-at_password=(.*)$/.exec(query)![1]; state.password = opts.storeAs ? opts.storeAs(sent) : sent; } return '[Succeed]'; })()
      : query.startsWith('cmd=getservertime') ? TIME
      : 'var model="X";');
    return { status: 200, ok: true, text: await text().then((t) => t), arrayBuffer: undefined as any } as any;
  };
  return { state, api: createCameraApi({ fetchImpl: ((u: string, i: any) => fetchImpl(u, i).then((r: any) => ({ ...r, text: async () => r.text }))) as any }) };
}

test('changePassword: reads the accounts, sets the password, proves the new one logs in', async () => {
  const { state, api } = pretendCamera({ password: 'oldpass1' });
  await api.changePassword('10.0.0.5', 'Sample@1234', { user: 'admin', pass: 'oldpass1' });
  assert.strictEqual(state.password, 'Sample@1234');
  assert.deepStrictEqual(state.calls, ['cmd=getuserattr', 'cmd=setuserattr', 'cmd=getserverinfo']);
});

test('changePassword with a wrong current login changes nothing', async () => {
  const { state, api } = pretendCamera({ password: 'oldpass1' });
  await assert.rejects(() => api.changePassword('10.0.0.5', 'Sample@1234', { user: 'admin', pass: 'WRONG' }), /\(401\)/);
  assert.strictEqual(state.password, 'oldpass1');
  assert.ok(!state.calls.includes('cmd=setuserattr'), 'no change was even attempted');
});

test('changePassword for a name that is not an account does not try to change anything', async () => {
  const { state, api } = pretendCamera({ password: 'oldpass1' });
  await assert.rejects(() => api.changePassword('10.0.0.5', 'Sample@1234', { user: 'root', pass: 'oldpass1' }), /not one of the camera's accounts|\(401\)/);
  assert.ok(!state.calls.includes('cmd=setuserattr'));
});

test('changePassword says when the camera ignored the change, and when it stored something else', async () => {
  const ignored = pretendCamera({ password: 'oldpass1', ignoreChange: true });
  await assert.rejects(() => ignored.api.changePassword('10.0.0.5', 'Sample@1234', { user: 'admin', pass: 'oldpass1' }), /still uses the old one/);
  const garbled = pretendCamera({ password: 'oldpass1', storeAs: (sent) => sent.toUpperCase() });
  await assert.rejects(() => garbled.api.changePassword('10.0.0.5', 'Sample@1234', { user: 'admin', pass: 'oldpass1' }), /rejects both/);
});

test('changePassword refuses a bad new password before talking to the camera', async () => {
  const { state, api } = pretendCamera({ password: 'oldpass1' });
  await assert.rejects(() => api.changePassword('10.0.0.5', 'has space1', { user: 'admin', pass: 'oldpass1' }), /New password must be/);
  assert.deepStrictEqual(state.calls, []);
});

test('a 200 page saying the login failed counts as a rejected login for every call', async () => {
  const { api } = pretendCamera({ password: 'oldpass1' });
  await assert.rejects(() => api.getTime('10.0.0.5', { user: 'admin', pass: 'nope' }), /\(401\)/);
  assert.strictEqual((await api.getTime('10.0.0.5', { user: 'admin', pass: 'oldpass1' })).settings.timezone, 'Asia/Calcutta');
});

test('setTime from the computer turns internet time off and sends the time in the chosen zone', async () => {
  const urls: string[] = [];
  const api = createCameraApi({ fetchImpl: async (url) => { urls.push(decodeURIComponent(url)); return { status: 200, ok: true, text: async () => '[Succeed]' }; } });
  await api.setTime('10.0.0.5', { ...ZONE, ntpEnabled: true }, true, {}, new Date('2026-11-30T12:14:53Z'));
  assert.ok(urls[0].includes('-time=2026.11.30.17.44.53'));
  assert.ok(urls[0].includes('-timezone=Asia/Calcutta'));
  assert.ok(urls[0].endsWith('cmd=setntpattr&-ntpenable=0'));
});
