# Camera Desktop App (Electron) — Design

Date: 2026-11-30 · Status: awaiting approval

## Intent and why
Replace the manual CamHiPro + terminal workflow for the HX6101S desk camera
(4 MP, Wi-Fi/Ethernet, RTSP) with one macOS Electron app that:
1. finds the camera over Bluetooth (BLE),
2. gives it Wi-Fi credentials (what CamHiPro does today),
3. finds the camera on the network (its IP changes; today it is hard-coded as
   `172.18.59.228` in a script),
4. shows live video from `rtsp://<ip>:554/11` inside the app window.

## Goals
- One app, one window, covers the whole flow.
- No hand-edited IPs: discovery finds the camera and remembers it.
- Low-latency live view (replacing `ffplay -fflags nobuffer -flags low_delay`).

## Non-goals
- Audio, recording, snapshots, multi-camera grids (later).
- Windows/Linux support (macOS first; code kept portable).
- Cloud/internet features. The camera network has no internet.

## Anti-goals
- Hard-coded IPs or credentials in source.
- A BLE provisioning step that "works" by guessing an unknown protocol.

## Constraints
- Node 22, ffmpeg/ffplay at `/opt/homebrew/bin` (already installed).
- The camera's BLE Wi-Fi setup protocol is proprietary/undocumented. It must be
  observed (nRF Connect or PacketLogger on a phone running CamHiPro) before
  provisioning can be implemented.
- Electron built-in Web Bluetooth is BLE-only (no classic Bluetooth).
- macOS asks for Bluetooth and Local Network permission on first use.

## Approaches considered
1. Lean: built-in Bluetooth + discovery, video in an external `ffplay` window.
   Fastest, but video lives outside the app.
2. **Chosen: everything in one window.** Same Bluetooth + discovery, ffmpeg
   streams video into the app. More work, real-product feel.
3. `noble` native BLE library. More control, but native build and permission
   friction; only a fallback if Web Bluetooth fails on this camera.

## Design
- **Main process (Node):** network discovery, ffmpeg child process, settings
  store, IPC to the UI.
- **Renderer (UI):** four panels: Bluetooth, Wi-Fi setup, Discovery, Live view.
  Plain HTML/JS to start; no framework.
- **Bluetooth:** Web Bluetooth via Electron's `select-bluetooth-device` event.
  Stage 1 is an explorer that scans, connects, and dumps GATT services and
  characteristics so the provisioning protocol can be learned.
- **Discovery:** (a) sweep the local /24 for open TCP 554, (b) mDNS browse,
  (c) ONVIF WS-Discovery on UDP 3702. Merge results, show a list, remember the
  last chosen camera.
- **Live view:** main process spawns
  `ffmpeg -rtsp_transport tcp -fflags nobuffer -flags low_delay -i rtsp://<ip>:554/11 -c:v copy -f mp4 -movflags frag_keyframe+empty_moov+default_base_moof pipe:1`,
  forwards over a local WebSocket to a `<video>` using Media Source Extensions.
  Fallback if the codec is not browser-friendly: transcode to MJPEG.
- **RTSP path/credentials:** default path `/11` (from existing scripts); path
  list from `view_stream.sh` used as a fallback probe; credentials entered in UI
  and kept in the macOS keychain via Electron `safeStorage`, never in source.

## Build order
1. App shell + BLE explorer (scan, connect, dump services).
2. Network discovery.
3. In-app live view.
4. Wi-Fi provisioning over BLE, once the protocol is captured.

## Left to the builder
Folder layout, packaging (electron-builder), test setup, and UI styling.
