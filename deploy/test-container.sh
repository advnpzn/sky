#!/usr/bin/env bash
# Smoke test a built image on loopback using a disposable feed and archive.
set -euo pipefail
cd "$(dirname "$0")/.."
export SKY_IMAGE="${1:-sky:local}" SKY_BIND=127.0.0.1 SKY_PORT=0
feed=$(mktemp -d)
export SKY_FEED="$feed"
project="sky-test-${feed##*.}"
compose=(docker compose --env-file /dev/null -p "${project,,}" -f compose.yaml)
cleanup() {
    if (( $? != 0 )); then "${compose[@]}" logs --tail 60 || true; fi
    "${compose[@]}" down --volumes --timeout 10
    rm -f -- "$feed/aircraft.json" "$feed/receiver.json" "$feed/next"
    rmdir "$feed"
}
trap cleanup EXIT
chmod 755 "$feed"
umask 022
ts=$(date +%s)
printf '{"now":%s,"aircraft":[{"hex":"abc123","flight":"SKY42","lat":12,"lon":79,"alt_baro":12000}]}' "$ts" > "$feed/aircraft.json"
echo '{"lat":12,"lon":79}' > "$feed/receiver.json"
start() {
    "${compose[@]}" up --no-build --pull never --wait --wait-timeout 75 --force-recreate
    url="http://$("${compose[@]}" port sky 8787)"
}
get() {
    curl -fsS --max-time 5 "$url$1"
}
start
asset=$(get / | grep -oE 'sky-assets/index-[a-zA-Z0-9_-]+\.js' | head -1)
test -n "$asset"
curl -fsS --max-time 5 -D - -o /dev/null "$url/$asset" | grep -i 'cache-control: .*immutable'
curl -fsS --max-time 5 -D - -o /dev/null "$url/data/aircraft.json" | grep -i 'cache-control: no-store'
"${compose[@]}" exec -T sky python -m sky.diagnostics >/dev/null
"${compose[@]}" exec -T sky python -c 'from sky.db import connect; from sky.indexes import ready; assert ready(connect(readonly=True))'
get /api/v1/health | grep -q '"state":"recording"'
get /data/aircraft.json | grep -q 'SKY42'
get /data/receiver.json | grep -qx '{"refresh":1000}'
get /api/v1/flights | grep -q 'SKY42'
"${compose[@]}" exec -T sky sh -ec '
    test "$(id -u)" != 0
    test ! -w /run/readsb/aircraft.json
    test -w /var/lib/sky/sky.db
    test ! -e /app/apps/backend/.venv/bin/pytest
    ! command -v node
'
# A directory bind must see the decoder replacing its file. The same archive
# must survive replacement of the container with a new one.
printf '{"now":%s,"aircraft":[]}' "$(date +%s)" > "$feed/next"
mv "$feed/next" "$feed/aircraft.json"
get /data/aircraft.json | grep -q '"aircraft":\[\]'
start
get "/api/v1/playback?start=$ts&end=$((ts+1))" | grep -q 'abc123'
echo "Sky container checks passed"
