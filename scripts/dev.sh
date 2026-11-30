#!/bin/zsh
# Fresh dev start: kill leftovers from earlier runs, run in foreground, clean up on exit.
cd "${0:A:h}/.."
ROOT="$PWD"
pkill -f "$ROOT/node_modules/.bin/electronmon" 2>/dev/null
pkill -f "$ROOT/node_modules/electron/dist" 2>/dev/null
pkill -f "ffmpeg.*rtsp_transport tcp.*pipe:1" 2>/dev/null
sleep 0.5
cleanup() {
  pkill -P $$ 2>/dev/null
  pkill -f "$ROOT/node_modules/electron/dist" 2>/dev/null
  pkill -f "ffmpeg.*rtsp_transport tcp.*pipe:1" 2>/dev/null
}
trap cleanup EXIT INT TERM
exec_cmd="$ROOT/node_modules/.bin/electronmon"
"$exec_cmd" .
