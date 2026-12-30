#!/usr/bin/env bash
# Start a single local receiver and UI session. Keep production services separate.
set -euo pipefail
umask 077
cd "$(dirname "$0")"
if [[ ! -x apps/backend/.venv/bin/python || ! -f apps/sky/dist/index.html ]]; then
    echo "Build Sky with ./install.sh first." >&2
    exit 1
fi
export SKY_FEED="$(realpath -m "${SKY_FEED:-/run/readsb}")"
if [[ ! -r "$SKY_FEED/aircraft.json" ]]; then
    echo "Set SKY_FEED to a decoder directory containing a readable aircraft.json." >&2
    exit 1
fi
export SKY_DATA="$(realpath -m "${SKY_DATA:-$PWD/.sky-data}")"
cd apps/backend
.venv/bin/python -m sky.recorder &
recorder=$!
.venv/bin/python -m sky.standalone &
server=$!
cleanup() {
    kill "$server" "$recorder" 2>/dev/null || true
    wait "$server" "$recorder" 2>/dev/null || true
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
wait -n "$server" "$recorder"
