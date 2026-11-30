// Web Bluetooth explorer. Exposes window.BleExplorer.exploreDevice().
(function () {
  const STANDARD_16BIT = [];
  for (let u = 0x1800; u <= 0x185f; u++) STANDARD_16BIT.push(u);
  const OPTIONAL_SERVICES = [...STANDARD_16BIT, 0x1910, 0xffe0, 0xfff0, 0xfee7];

  // BluetoothCharacteristicProperties exposes flags as prototype getters, so Object.keys() is empty.
  const PROP_NAMES = ['broadcast', 'read', 'writeWithoutResponse', 'write', 'notify', 'indicate', 'authenticatedSignedWrites'];

  const toHex = (dv) =>
    Array.from(new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength), (b) => b.toString(16).padStart(2, '0')).join('');

  async function exploreDevice() {
    if (!navigator.bluetooth) throw new Error('Web Bluetooth is not available in this window');
    const device = await navigator.bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: OPTIONAL_SERVICES,
    });
    const result = { name: device.name || '(unnamed)', services: [] };
    const server = await device.gatt.connect();
    try {
      const services = await server.getPrimaryServices();
      for (const svc of services) {
        const entry = { uuid: svc.uuid, characteristics: [] };
        let chars = [];
        try {
          chars = await svc.getCharacteristics();
        } catch (err) {
          entry.error = err.message;
        }
        for (const ch of chars) {
          const properties = PROP_NAMES.filter((k) => ch.properties[k]);
          const c = { uuid: ch.uuid, properties };
          if (ch.properties.read) {
            try {
              c.value = toHex(await ch.readValue());
            } catch (err) {
              c.error = err.message;
            }
          }
          entry.characteristics.push(c);
        }
        result.services.push(entry);
      }
    } finally {
      try { device.gatt.disconnect(); } catch { /* ignore */ }
    }
    return result;
  }

  function formatDump(info) {
    const lines = [`Device: ${info.name}`];
    for (const s of info.services) {
      lines.push(`Service ${s.uuid}${s.error ? ` (error: ${s.error})` : ''}`);
      for (const c of s.characteristics) {
        lines.push(`  Char ${c.uuid} [${c.properties.join(',')}]${c.value !== undefined ? ` = ${c.value}` : ''}${c.error ? ` (read error: ${c.error})` : ''}`);
      }
    }
    return lines.join('\n');
  }

  window.BleExplorer = { exploreDevice, formatDump };
})();
