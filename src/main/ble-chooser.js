// Bridges Electron's 'select-bluetooth-device' event to a renderer-driven picker.
function createBleChooser() {
  let callback = null;
  const devices = new Map();

  function clear() {
    callback = null;
    devices.clear();
  }

  return {
    onSelect(event, deviceList, cb) {
      event.preventDefault();
      callback = cb;
      // A device often advertises its name in only some packets. Never replace a known name with an empty one.
      for (const d of deviceList || []) {
        const prev = devices.get(d.deviceId);
        devices.set(d.deviceId, prev && prev.deviceName && !d.deviceName ? { ...d, deviceName: prev.deviceName } : d);
      }
    },
    choose(deviceId) {
      if (!callback || !devices.has(deviceId)) return false;
      const cb = callback;
      clear();
      cb(deviceId);
      return true;
    },
    cancel() {
      if (!callback) return;
      const cb = callback;
      clear();
      cb('');
    },
    list() {
      return [...devices.values()].map((d) => ({ deviceId: d.deviceId, deviceName: d.deviceName || '' }));
    },
  };
}

module.exports = { createBleChooser };
