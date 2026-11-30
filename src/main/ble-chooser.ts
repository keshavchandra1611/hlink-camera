import type { BleDevice } from '../shared/types';

type Chosen = (deviceId: string) => void;
interface RawDevice { deviceId: string; deviceName: string }

// Bridges Electron's 'select-bluetooth-device' event to a renderer-driven picker.
export function createBleChooser() {
  let callback: Chosen | null = null;
  const devices = new Map<string, RawDevice>();

  function clear() {
    callback = null;
    devices.clear();
  }

  return {
    onSelect(event: { preventDefault(): void }, deviceList: RawDevice[] | undefined, cb: Chosen): void {
      event.preventDefault();
      callback = cb;
      // A device often advertises its name in only some packets. Never replace a known name with an empty one.
      for (const d of deviceList || []) {
        const prev = devices.get(d.deviceId);
        devices.set(d.deviceId, prev && prev.deviceName && !d.deviceName ? { ...d, deviceName: prev.deviceName } : d);
      }
    },
    choose(deviceId: string): boolean {
      if (!callback || !devices.has(deviceId)) return false;
      const cb = callback;
      clear();
      cb(deviceId);
      return true;
    },
    cancel(): void {
      if (!callback) return;
      const cb = callback;
      clear();
      cb('');
    },
    list(): BleDevice[] {
      return [...devices.values()].map((d) => ({ deviceId: d.deviceId, deviceName: d.deviceName || '' }));
    },
  };
}

