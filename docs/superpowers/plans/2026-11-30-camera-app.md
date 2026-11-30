# Camera Desktop App Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One macOS Electron app that finds the HX6101S camera over BLE, finds it on the network, and shows its live RTSP video in-window (Wi-Fi provisioning over BLE added once the protocol is captured).

**Architecture:** Electron main process owns everything that needs Node (network discovery, ffmpeg child process, settings, WebSocket server); a plain HTML/JS renderer shows four panels and talks to main over a `contextBridge` preload API. BLE uses Electron's built-in Web Bluetooth in the renderer. Pure logic lives in small `src/main/*.js` modules tested with `node:test`.

**Tech Stack:** Electron, Node 22, `bonjour-service` (mDNS), `ws` (WebSocket), `node:dgram`/`node:net`/`node:child_process`, `node:test`, ffmpeg at `/opt/homebrew/bin/ffmpeg`.

**Spec:** `docs/superpowers/specs/2026-11-30-camera-app-design.md`

## Global Constraints

- Project root: `/Users/keshav1611/My_Data/PW/PW_PlatformIO/Z_Camera-Stand/Electron`; Node 22; macOS first.
- No hard-coded camera IP or credentials anywhere in source. Credentials go through Electron `safeStorage` only.
- RTSP: port `554`, default path `/11`, fallback probe paths from `../wireless/view_stream.sh` (`11 12 onvif1 onvif2 live/ch0 stream1 h264 Streaming/Channels/101`).
- Discovery: TCP 554 sweep of local subnet + mDNS + ONVIF WS-Discovery (UDP multicast `239.255.255.250:3702`).
- ffmpeg flags: `-rtsp_transport tcp -fflags nobuffer -flags low_delay`, output fragmented MP4 to `pipe:1`.
- BLE is Web Bluetooth only (BLE, no classic Bluetooth). Provisioning is not implemented until the protocol is captured.
- Renderer: `contextIsolation: true`, `nodeIntegration: false`, no framework.
- Tests: `node --test` (built in), files under `test/`.

## Review Focus

- Subnet that is not /24 (e.g. `255.255.252.0`): sweep must cover the whole range, capped (max 1024 hosts) rather than hang.
- No network (Wi-Fi off, no non-internal IPv4 interface): discovery returns an empty list with an error message, never throws.
- ffmpeg missing or exits immediately: live view shows a clear error and does not crash main.
- Camera requires auth / returns 401: UI prompts for credentials instead of a blank video.
- Stream drops or camera IP changes mid-stream: viewer shows "reconnecting" and re-runs discovery; no orphan ffmpeg processes after window close.
- BLE permission denied or no device chosen: explorer shows the reason; no unhandled rejection.
- Several cameras found: list them all, never auto-play an ambiguous one.

---

### Task 1: Project init and app shell

**Files:**
- Create: `package.json`, `.gitignore` (ignore `node_modules`, `*.pem`, `.env`), `src/main/main.js`, `src/main/preload.js`, `src/renderer/index.html`, `src/renderer/app.js`, `src/renderer/style.css`, `test/shell.test.js`

**Interfaces:**
- Produces: `package.json` scripts `start` (`electron .`) and `test` (`node --test test/`); `window.api` object exposed by preload (extended by later tasks): `api.ping(): Promise<'pong'>`. Four empty panels in `index.html` with ids `panel-ble`, `panel-wifi`, `panel-discovery`, `panel-live`.

- [ ] **Step 1: Write failing test** `test/shell.test.js::package declares start and test scripts` asserting `package.json` has `main === 'src/main/main.js'`, `scripts.start === 'electron .'`, `scripts.test === 'node --test test/'`; and `index.html` contains the four panel ids.
- [ ] **Step 2: Run** `npm test` — Expected: FAIL (no package.json).
- [ ] **Step 3:** `git init`; `npm init -y`; `npm i electron ws bonjour-service`; write the files above. `main.js` creates a 1100x720 `BrowserWindow` with preload and `contextIsolation`, registers `ipcMain.handle('ping', () => 'pong')`.
- [ ] **Step 4: Run** `npm test` — Expected: PASS. Then `npm start` — a window with four labeled panels opens.
- [ ] **Step 5: Commit** `git add -A && git commit -m "chore: init electron app shell"`

### Task 2: Settings and credential store

**Files:**
- Create: `src/main/settings.js`, `test/settings.test.js`
- Modify: `src/main/main.js` (register IPC), `src/main/preload.js`

**Interfaces:**
- Produces: `createSettings({ dir, safeStorage }) -> { get(key), set(key, value), setCredentials(user, pass), getCredentials() -> {user, pass} | null }`. Values persisted as JSON in `dir/settings.json`; credentials encrypted via `safeStorage.encryptString` and stored base64. IPC/preload: `api.settings.get/set`, `api.settings.setCredentials`, `api.settings.getCredentials`. Keys used later: `lastCameraIp`.

- [ ] **Step 1: Write failing tests** with a fake `safeStorage` (`encryptString` = base64 of string, `decryptString` reverse) and a temp dir: `set then get returns value after re-creating store`; `credentials are not stored in plain text in settings.json` (file text must not contain the password); `getCredentials returns null when unset`.
- [ ] **Step 2: Run** `node --test test/settings.test.js` — Expected: FAIL.
- [ ] **Step 3: Implement** `createSettings` in `src/main/settings.js`; in `main.js` call it with `app.getPath('userData')` and real `safeStorage`; expose over IPC.
- [ ] **Step 4: Run** `npm test` — Expected: PASS.
- [ ] **Step 5: Commit** `feat: settings store with encrypted credentials`

### Task 3: Bluetooth explorer

**Files:**
- Create: `src/renderer/ble.js`, `src/main/ble-chooser.js`, `test/ble-chooser.test.js`
- Modify: `src/main/main.js`, `src/renderer/index.html`, `src/renderer/app.js`

**Interfaces:**
- Produces: `createBleChooser() -> { onSelect(event, deviceList, callback), choose(deviceId), cancel(), list() }` in main: handles `webContents.on('select-bluetooth-device')`, accumulates `deviceList` (dedupe by `deviceId`), exposes it over IPC `ble:devices`; renderer calls `api.ble.choose(deviceId)`. Renderer `ble.js`: `exploreDevice() -> Promise<{name, services:[{uuid, characteristics:[{uuid, properties:string[], value?:string(hex)}]}]}>` using `navigator.bluetooth.requestDevice({acceptAllDevices:true, optionalServices:[...]})`, connect, enumerate services and characteristics, read readable values as hex. Panel shows scanned list, a Connect button, and a text dump with a Copy button.

- [ ] **Step 1: Write failing tests** for `createBleChooser`: `dedupes devices by id`; `choose calls the stored callback with that id`; `cancel calls callback with empty string`; `choose with unknown id is ignored`.
- [ ] **Step 2: Run** `node --test test/ble-chooser.test.js` — Expected: FAIL.
- [ ] **Step 3: Implement** chooser and renderer explorer; surface permission-denied / user-cancel errors as text in the panel. Note: `optionalServices` must be listed to enumerate services; use the full list of 16-bit standard services plus `0xFFE0`, `0xFFF0`, `0xFEE7` and ask Web Bluetooth with `acceptAllDevices`.
- [ ] **Step 4: Run** `npm test` — PASS. Manual check: `npm start`, click Scan, camera appears, Connect dumps its services. Save the dump to `docs/ble-capture/` for Task 7.
- [ ] **Step 5: Commit** `feat: BLE explorer panel`

### Task 4: Network discovery

**Files:**
- Create: `src/main/discovery/subnet.js`, `src/main/discovery/sweep.js`, `src/main/discovery/mdns.js`, `src/main/discovery/onvif.js`, `src/main/discovery/index.js`, `test/discovery.test.js`
- Modify: `src/main/main.js`, `src/main/preload.js`, `src/renderer/app.js`, `src/renderer/index.html`

**Interfaces:**
- Produces:
  - `subnet.js`: `hostsInSubnet(ip: string, netmask: string, cap = 1024) -> string[]` (excludes network/broadcast and own IP); `localSubnets() -> {ip, netmask}[]` (non-internal IPv4 from `os.networkInterfaces()`).
  - `sweep.js`: `sweepPort(hosts: string[], port: number, { connect, timeoutMs = 800, concurrency = 64 }) -> Promise<string[]>` (`connect(host, port, timeoutMs) -> Promise<boolean>` injectable; default uses `net.Socket`).
  - `mdns.js`: `browseMdns(ms = 3000) -> Promise<{ip, name}[]>` via `bonjour-service`, types `rtsp`, `onvif`, `http`.
  - `onvif.js`: `probeOnvif(ms = 3000) -> Promise<{ip, xaddrs}[]>`; also export `buildProbe(messageId) -> string` (SOAP Probe XML).
  - `index.js`: `discoverCameras() -> Promise<{cameras: {ip, name?, sources: ('rtsp'|'mdns'|'onvif')[]}[], error?: string}>` merges by IP. IPC `discovery:run`; renderer shows a list with a "Use this camera" button that stores `lastCameraIp`.

- [ ] **Step 1: Write failing tests:** `hostsInSubnet for 192.168.1.10/255.255.255.0 returns 253 hosts without .0 .255 or self`; `hostsInSubnet caps /22 at 1024`; `sweepPort returns only hosts where connect resolves true (fake connect)`; `sweepPort respects concurrency` (track max in-flight ≤ limit); `buildProbe contains a Probe action and the given message id`; `discoverCameras merges same ip from two sources into one entry with both sources`; `discoverCameras returns error and empty list when no interfaces`.
- [ ] **Step 2: Run** `node --test test/discovery.test.js` — Expected: FAIL.
- [ ] **Step 3: Implement** modules; `discoverCameras` runs sweep, mDNS, and ONVIF in parallel via `Promise.allSettled` so one failing source never aborts the others (injectable sources for tests).
- [ ] **Step 4: Run** `npm test` — PASS. Manual: with the camera on Wi-Fi, Discover lists its IP.
- [ ] **Step 5: Commit** `feat: network camera discovery`

### Task 5: In-app live view

**Files:**
- Create: `src/main/stream/rtsp.js`, `src/main/stream/ffmpeg.js`, `src/main/stream/server.js`, `src/renderer/player.js`, `test/stream.test.js`
- Modify: `src/main/main.js`, `src/main/preload.js`, `src/renderer/index.html`, `src/renderer/app.js`

**Interfaces:**
- Produces:
  - `rtsp.js`: `buildRtspUrl({ip, path = '11', user?, pass?}) -> string` (percent-encodes credentials); `PROBE_PATHS: string[]` (the Global Constraints list); `probePath(ip, { user, pass, runProbe }) -> Promise<string | null>` where `runProbe(url) -> Promise<boolean>` defaults to `ffprobe`.
  - `ffmpeg.js`: `buildFfmpegArgs(url: string) -> string[]` (flags from Global Constraints, `-c:v copy -an -f mp4 -movflags frag_keyframe+empty_moov+default_base_moof pipe:1`); `startFfmpeg(url, { spawn, onData, onExit }) -> { stop() }`.
  - `server.js`: `createStreamServer({ startFfmpeg }) -> { start(url) -> Promise<{port}>, stop() }` — local `ws` server on `127.0.0.1` ephemeral port; forwards ffmpeg chunks to the connected client; `stop()` kills ffmpeg and closes sockets.
  - Renderer `player.js`: `play(port)` opens the WebSocket, feeds chunks to a `MediaSource` `SourceBuffer` (`video/mp4; codecs="avc1.640029"`, falling back to detecting from first chunk), shows status text `connecting | live | reconnecting | error: <msg>`. IPC: `stream:start({ip})`, `stream:stop`, status events `stream:status`.

- [ ] **Step 1: Write failing tests:** `buildRtspUrl with no creds is rtsp://ip:554/11`; `buildRtspUrl percent-encodes @ and : in password`; `buildFfmpegArgs contains -rtsp_transport tcp and -fflags nobuffer and ends with pipe:1`; `probePath returns first path whose runProbe is true`; `probePath returns null when none work`; `server.stop kills ffmpeg and is safe to call twice`; `ffmpeg spawn error (ENOENT) is reported via onExit with a message, not thrown`; `401 stderr text maps to status "auth-required"`.
- [ ] **Step 2: Run** `node --test test/stream.test.js` — Expected: FAIL.
- [ ] **Step 3: Implement** modules (`spawn` injectable). On window close and app quit call `server.stop()`. Auth-required status triggers a credentials prompt in the Live panel that calls `api.settings.setCredentials` and retries. On unexpected ffmpeg exit, status becomes `reconnecting`, re-run `discoverCameras` once, retry up to 3 times with backoff.
- [ ] **Step 4: Run** `npm test` — PASS. Manual: pick the discovered camera, video plays in-window within ~2 s; unplug camera, status shows reconnecting; quit app, `pgrep ffmpeg` shows nothing.
- [ ] **Step 5: Commit** `feat: in-app live view via ffmpeg and MSE`

### Task 6: Wi-Fi panel and provisioning interface

**Files:**
- Create: `src/main/provisioning.js`, `test/provisioning.test.js`
- Modify: `src/renderer/index.html`, `src/renderer/app.js`

**Interfaces:**
- Produces: `provisioning.js`: `encodeWifiCredentials(ssid: string, password: string) -> Uint8Array` throws `Error('Provisioning protocol not captured yet')` until Task 7 supplies it; renderer `provisionWifi(device, ssid, password) -> Promise<void>`. Wi-Fi panel has SSID and password inputs and a "Send to camera" button, disabled with the message "Waiting for BLE capture" while the encoder throws. Password is never stored or logged.

- [ ] **Step 1: Write failing tests:** `encodeWifiCredentials throws the not-captured error until implemented`; `provisionWifi never logs the password` (spy on `console`).
- [ ] **Step 2: Run** `node --test test/provisioning.test.js` — FAIL.
- [ ] **Step 3: Implement** the stub, panel, and disabled state.
- [ ] **Step 4: Run** `npm test` — PASS.
- [ ] **Step 5: Commit** `feat: wi-fi panel with provisioning stub`

### Task 7: Capture protocol and implement provisioning (blocked on user)

**Files:**
- Create: `docs/ble-capture/NOTES.md`
- Modify: `src/main/provisioning.js`, `test/provisioning.test.js`

**Interfaces:**
- Consumes: Task 3's GATT dump and a user-supplied capture of CamHiPro provisioning (nRF Connect log or PacketLogger export): service/characteristic UUIDs, write payloads, and any ack/notify bytes.
- Produces: real `encodeWifiCredentials` plus the write sequence in `provisionWifi`.

- [ ] **Step 1:** User runs CamHiPro provisioning with the capture running and shares the log; record UUIDs and byte layout in `NOTES.md`.
- [ ] **Step 2: Write failing test** `encodeWifiCredentials produces the exact bytes captured for ssid X / password Y` using bytes from the capture.
- [ ] **Step 3:** Implement encoder and write/notify sequence; update the Wi-Fi panel to enable the button.
- [ ] **Step 4: Run** `npm test` — PASS. Manual: provision a camera, then Discovery finds it on the new network.
- [ ] **Step 5: Commit** `feat: BLE wi-fi provisioning`
