import fs from 'node:fs';
import path from 'node:path';
import type { SafeStorage } from 'electron';

const CRED_KEY = '__credentials';

export interface SettingsStore {
  get(key: string): unknown;
  set(key: string, value: unknown): void;
  setCredentials(user: string, pass: string): void;
  getCredentials(): { user: string; pass: string } | null;
  clear(): void;
}

type CryptoLike = Pick<SafeStorage, 'isEncryptionAvailable' | 'encryptString' | 'decryptString'>;

export function createSettings({ dir, safeStorage }: { dir: string; safeStorage: CryptoLike }): SettingsStore {
  const file = path.join(dir, 'settings.json');

  function read(): Record<string, unknown> {
    try {
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
    } catch {
      return {};
    }
  }

  function write(data: Record<string, unknown>): void {
    fs.mkdirSync(dir, { recursive: true });
    const tmpFile = `${file}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2), { mode: 0o600 });
    fs.renameSync(tmpFile, file);
  }

  return {
    get(key: string) {
      if (key === CRED_KEY) return undefined;
      return read()[key];
    },
    set(key: string, value: unknown) {
      if (key === CRED_KEY) throw new Error('reserved key');
      const data = read();
      data[key] = value;
      write(data);
    },
    setCredentials(user: string, pass: string) {
      if (!safeStorage.isEncryptionAvailable()) throw new Error('Secure encryption is not available');
      const blob = safeStorage.encryptString(JSON.stringify({ user, pass })).toString('base64');
      const data = read();
      data[CRED_KEY] = blob;
      write(data);
    },
    // Forget everything: saved camera, IP, stream path and the encrypted login.
    clear() {
      try { fs.rmSync(file, { force: true }); } catch { /* nothing to remove */ }
      try { fs.rmSync(`${file}.tmp`, { force: true }); } catch { /* nothing to remove */ }
    },
    getCredentials(): { user: string; pass: string } | null {
      const blob = read()[CRED_KEY];
      if (typeof blob !== 'string' || !blob) return null;
      try {
        const { user, pass } = JSON.parse(safeStorage.decryptString(Buffer.from(blob, 'base64')));
        return { user, pass };
      } catch {
        return null;
      }
    },
  };
}

