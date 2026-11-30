const fs = require('node:fs');
const path = require('node:path');

const CRED_KEY = '__credentials';

function createSettings({ dir, safeStorage }) {
  const file = path.join(dir, 'settings.json');

  function read() {
    try {
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
    } catch {
      return {};
    }
  }

  function write(data) {
    fs.mkdirSync(dir, { recursive: true });
    const tmpFile = `${file}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2), { mode: 0o600 });
    fs.renameSync(tmpFile, file);
  }

  return {
    get(key) {
      if (key === CRED_KEY) return undefined;
      return read()[key];
    },
    set(key, value) {
      if (key === CRED_KEY) throw new Error('reserved key');
      const data = read();
      data[key] = value;
      write(data);
    },
    setCredentials(user, pass) {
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
    getCredentials() {
      const blob = read()[CRED_KEY];
      if (!blob) return null;
      try {
        const { user, pass } = JSON.parse(safeStorage.decryptString(Buffer.from(blob, 'base64')));
        return { user, pass };
      } catch {
        return null;
      }
    },
  };
}

module.exports = { createSettings };
