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
      for (const d of deviceList || []) devices.set(d.deviceId, d);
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
