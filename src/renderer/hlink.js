// HLINK camera BLE protocol: pure functions (no Bluetooth calls here).
// UMD: `window.Hlink` in the renderer, `require()` in tests.
// Byte-exact rules come from lamp-android-handover.md; do not reinterpret.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Hlink = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const UUID = {
    service: '00001910-0000-1000-8000-00805f9b34fb',
    uid: '00002b11-0000-1000-8000-00805f9b34fb',
    command: '00002b12-0000-1000-8000-00805f9b34fb',
    result: '00002b13-0000-1000-8000-00805f9b34fb',
  };
  const ADVERT_NAME = 'HLINK';
  const CMD_SCAN = Uint8Array.from([0x20, 0x27]); // " '"  ask the camera to scan Wi-Fi
  const CMD_RADIO = Uint8Array.from([0x20, 0x26]); // " &"  radio-type query (reply not parsed)
  const CREDS_TAG = [0x20, 0x24]; // " $"
  const END_MARK = [0xfd, 0xfe];
  const CHUNK_SIZE = 20;
  const CHUNK_GAP_MS = 20;

  const enc = new TextEncoder();
  const dec = new TextDecoder('utf-8');

  function isAdvertName(name) {
    return typeof name === 'string' && name.trim().toUpperCase() === ADVERT_NAME;
  }

  // "SSAU-285872-CDDAD_2" -> "SSAU-285872-CDDAD"
  function uidFromRaw(raw) {
    return String(raw || '').split('_')[0];
  }

  function buildCredsPayload(ssid, password) {
    if (typeof ssid !== 'string' || !ssid) throw new Error('Wi-Fi name is required');
    const json = JSON.stringify({ s: ssid, p: String(password ?? ''), l: 0, t: '0', d: 0 });
    const body = enc.encode(json);
    const out = new Uint8Array(CREDS_TAG.length + body.length + END_MARK.length);
    out.set(CREDS_TAG, 0);
    out.set(body, CREDS_TAG.length);
    out.set(END_MARK, CREDS_TAG.length + body.length);
    return out;
  }

  function chunk(bytes, size = CHUNK_SIZE) {
    const parts = [];
    for (let i = 0; i < bytes.length; i += size) parts.push(bytes.slice(i, i + size));
    return parts;
  }

  // RSSI is positive (70 strong, 34 weak). Normalise to 0..100.
  function normaliseRssi(r) {
    if (typeof r !== 'number' || Number.isNaN(r)) return 50;
    if (r > 0) return Math.min(100, r);
    return Math.max(0, Math.min(100, r + 100));
  }

  // {"slt":[{"s":"ssid","r":70}, ...]}  ->  [{ssid, strength}] or null ("not yet").
  function parseScanList(text) {
    let obj;
    try {
      obj = JSON.parse(text);
    } catch {
      return null;
    }
    if (!obj || !Array.isArray(obj.slt)) return null; // {"slt":"ok"} etc.
    const list = [];
    for (const e of obj.slt) {
      if (!e || typeof e.s !== 'string' || !e.s) continue;
      list.push({ ssid: e.s, strength: normaliseRssi(e.r) });
    }
    return list.sort((a, b) => b.strength - a.strength);
  }

  // Reassembles the framed push on 0x2b13: {"slt":"S"} ... fragments ... {"slt":"E","L":n}.
  // Buffers raw BYTES (L counts bytes, UTF-8 can straddle notifications).
  function createListAssembler() {
    let chunks = null;
    return {
      reset() { chunks = null; },
      push(bytes) {
        const text = dec.decode(bytes);
        if (text === '{"slt":"S"}') { chunks = []; return null; }
        const end = /^\{"slt":"E","L":(\d+)\}$/.exec(text);
        if (end) {
          if (!chunks) return null;
          const total = chunks.reduce((n, c) => n + c.length, 0);
          const all = new Uint8Array(total);
          let o = 0;
          for (const c of chunks) { all.set(c, o); o += c.length; }
          chunks = null;
          if (total < Number(end[1])) return null; // a notification was lost
          return parseScanList(dec.decode(all));
        }
        if (chunks) { chunks.push(Uint8Array.from(bytes)); return null; }
        return parseScanList(text); // short list sent whole, no markers
      },
    };
  }

  // Ack for the credentials: {"wifimsg":"ok"}, {"state":"ok"}, or a non-JSON body containing ok.
  // The idle value {"slt":"ok"} is NOT an ack.
  function parseAck(text) {
    try {
      const o = JSON.parse(text);
      return !!o && (o.wifimsg === 'ok' || o.state === 'ok');
    } catch {
      return /ok/i.test(text);
    }
  }

  return {
    UUID, ADVERT_NAME, CMD_SCAN, CMD_RADIO, CHUNK_SIZE, CHUNK_GAP_MS,
    isAdvertName, uidFromRaw, buildCredsPayload, chunk, normaliseRssi,
    parseScanList, createListAssembler, parseAck,
  };
});
