import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { DiscoveredCamera, SavedCamera } from '../shared/types';

export interface CameraStatus { ok: boolean; text: string }

interface CameraApi {
  /** The camera the user picked, remembered by ID because its IP can change. */
  selected: SavedCamera | null;
  /** Result of the check made when the app starts (online / not answering). */
  status: CameraStatus | null;
  select(cam: { uid?: string; ip: string; name?: string; mac?: string }): Promise<void>;
  unselect(): Promise<void>;
  /** Everything the last Discover found on the network (kept for the session, shared by the panels). */
  found: DiscoveredCamera[];
  setFound(list: DiscoveredCamera[]): void;
}

const Ctx = createContext<CameraApi | null>(null);

export function useCamera(): CameraApi {
  const v = useContext(Ctx);
  if (!v) throw new Error('useCamera must be used inside <CameraProvider>');
  return v;
}

export function CameraProvider({ children }: { children: ReactNode }) {
  const [selected, setSelected] = useState<SavedCamera | null>(null);
  const [status, setStatus] = useState<CameraStatus | null>(null);
  const [found, setFound] = useState<DiscoveredCamera[]>([]);

  const select = useCallback(async (cam: { uid?: string; ip: string; name?: string; mac?: string }) => {
    const next: SavedCamera = { uid: cam.uid || '', ip: cam.ip, name: cam.name || '', ...(cam.mac ? { mac: cam.mac } : {}) };
    await window.api.settings.set('lastCameraIp', next.ip);
    await window.api.settings.set('lastCamera', next);
    setSelected(next);
  }, []);

  // Forget the camera: saved ID/IP and the running live view.
  const unselect = useCallback(async () => {
    setSelected(null);
    setStatus(null);
    await window.api.settings.set('lastCamera', null);
    await window.api.settings.set('lastCameraIp', null);
    try { await window.api.stream.stop(); } catch { /* not running */ }
  }, []);

  // On start: show the saved camera, then look it up by ID so a changed IP is fixed automatically.
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    (async () => {
      let saved = await window.api.settings.get<SavedCamera>('lastCamera');
      if (!saved) {
        const ip = await window.api.settings.get<string>('lastCameraIp'); // older saves had only the IP
        if (ip) saved = { uid: '', ip, name: '' };
      }
      if (!saved) return;
      setSelected(saved);
      setStatus({ ok: false, text: saved.uid ? 'checking…' : 'not verified (no camera ID saved)' });
      if (!saved.uid) return;
      const { device } = await window.api.hds.find(saved.uid, 6000);
      if (!device) { setStatus({ ok: false, text: 'not answering. Is it on this Wi-Fi? Click Discover.' }); return; }
      if (device.ip !== saved.ip || device.mac !== saved.mac) {
        await select({ uid: device.uid, ip: device.ip, name: device.name, mac: device.mac });
        setStatus({ ok: true, text: device.ip !== saved.ip ? 'online (address updated)' : 'online' });
      } else {
        setStatus({ ok: true, text: 'online' });
      }
    })().catch(() => {});
  }, [select]);

  const value = useMemo(() => ({ selected, status, select, unselect, found, setFound }), [selected, status, select, unselect, found]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
