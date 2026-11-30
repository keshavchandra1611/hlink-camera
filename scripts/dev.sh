#!/usr/bin/env zsh
# Fresh dev start: kill leftovers from earlier runs, build once, then watch TypeScript + the React window
# and run Electron (restarts on change). Everything stops when you press Ctrl+C.
cd "${0:A:h}/.."
ROOT="$PWD"
BIN="$ROOT/node_modules/.bin"
pkill -f "$BIN/electronmon" 2>/dev/null
pkill -f "$ROOT/node_modules/electron/dist" 2>/dev/null
pkill -f "$BIN/tsc.*tsconfig.main" 2>/dev/null
pkill -f "$BIN/vite" 2>/dev/null
pkill -f "ffmpeg.*rtsp_transport tcp.*pipe:1" 2>/dev/null
sleep 0.5
cleanup() {
  pkill -P $$ 2>/dev/null
  pkill -f "$BIN/tsc.*tsconfig.main" 2>/dev/null
  pkill -f "$BIN/vite" 2>/dev/null
  pkill -f "$ROOT/node_modules/electron/dist" 2>/dev/null
  pkill -f "ffmpeg.*rtsp_transport tcp.*pipe:1" 2>/dev/null
}
trap cleanup EXIT INT TERM
echo "Building…"
"$BIN/tsc" -p tsconfig.main.json || exit 1
"$BIN/vite" build --logLevel warn || exit 1
"$BIN/tsc" -p tsconfig.main.json --watch --preserveWatchOutput > /dev/null &
"$BIN/vite" build --watch --logLevel warn &
"$BIN/electronmon" .
