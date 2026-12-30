# Archive, performance and alerts

## Exploring the archive

Open **History > Recorded days** to browse days with recorded flight starts. Calendar days here use UTC. The From and Until controls use the time zone selected in Settings. Use **Search map area** to capture the visible map bounds, then search by text or date. Clear the area before selecting a new one. On phones, hide the sheet, position the map and reopen History.

Choose **Compare flights**, select two or three flights with positions and open the comparison. The timeline aligns first detections. Its clock follows the first flight's start. The altitude, speed and distance charts follow that same elapsed time. Distance sums plausible observed segments and omits broken fixes. **Copy replay link** captures the time and camera. Range replay also retains search, map area and selection. Shared URLs can disclose those selections.

Open a recorded flight for CSV, GeoJSON or GPX downloads. CSV contains all recorded samples, including missing positions. GeoJSON contains point features with the recorded values. GPX uses UTC times, meters and separate segments across broken fixes. The export stays in the browser.

**Statistics** compares peaks with the preceding period and shows message-rate trends, recent interruptions and estimated recording uptime. Uptime measures the observed interval between the first sample and the recording watermark, excluding known gaps over 20 seconds. An ongoing outage after the watermark is outside this estimate. Select **Map coverage for this period** to display observed cells. Use Layers to return to all-time coverage.

### Additions to the read-only API

All endpoints use the existing `/api/v1` prefix. Times are Unix seconds, with the end excluded.

- `flights?bounds=west,south,east,north` combines with search, pagination and the selected time interval. A flight needs a recorded position inside both bounds. West greater than east crosses the date line.
- `history/days?start=...&end=...` returns UTC day timestamps and session counts for at most 366 days.
- `statistics/coverage` accepts optional `start` and `end`. The default returns the original all-time heatmap.
- `statistics/outages?start=...&end=...` returns the observed span, total gap count, missing seconds and the 20 most recent clipped gaps.
- Repeated identical summary requests may reuse the last result for 15 seconds. Busy bulk endpoints can return 503 with a one-second retry delay. The client retries at most twice.

## Index rollout and rollback

New recorder databases start with derived indexes. Existing archives continue to use the v1 queries until an owner runs **prepare**. Run commands from the matching application release. Use the same data directory as the recorder. Maintain one recorder per database and enough local space for a full backup, index growth and the 20 GiB reserve.

For a managed systemd install, run

```sh
cd /opt/sky/backend
sudo -u sky-archive .venv/bin/python -B -m sky.indexes prepare
sudo -u sky-archive .venv/bin/python -B -m sky.indexes status
sudo -u sky-archive .venv/bin/python -B -m sky.diagnostics
```

For Compose, run from the project directory

```sh
docker compose exec -T sky python -m sky.indexes prepare
docker compose exec -T sky python -m sky.indexes status
docker compose exec -T sky python -m sky.diagnostics
```

For a local checkout, run from `apps/backend` with `SKY_DATA` set to the absolute archive path. Invoke `.venv/bin/python -m sky.indexes prepare`.

Each change takes an online backup and reopens it for an integrity check before editing the derived schema. Copy the printed backup off the receiver. The three-snapshot rotation also applies to these backups. A failed backup leaves the schema untouched. The running recorder builds in short transactions and resumes automatically after interruptions. Status reports version, ready flag, aircraft and session backfill cursors, the coverage timestamp and session cursor, and the trigram flag. Ready changes to 1 after row counts agree. Coverage backfill proceeds separately. Ranges outside completed UTC days are read from raw observations. Without trigram support, substring searches use the original matching logic.

Use **rebuild** in place of **prepare** to recreate derived structures. To roll back, use **remove** while the new release is still installed, then switch to the previous compatible release. The operation removes derived tables and triggers only. It preserves raw rows written since the backup, and keeps SQLite user_version at 1. Check the recording timestamp and replay a recent flight after any change. Stop writers before a disaster restore and follow the [operations guide](../SKY.md).

The local diagnostics command reads archive size, WAL size, available space, the latest recorder cycle, recording delay and retained backup metadata. Hourly size samples cover up to 30 days. The forecast uses database file growth after at least 24 hours and assumes unchanged free-space use elsewhere. There is no public diagnostics endpoint.

## Optional alerts

Use **Settings > Watchlist and alerts** for exact callsign, registration and ICAO matches plus saved aircraft. Saved identities and preferences stay in this browser. Enable alerts while Sky is open, select a cooldown and optionally set quiet hours in device time. Quiet hours can cross midnight. Browser notifications require explicit permission. A suspended or closed tab cannot deliver reliable background alerts.

For private receiver notifications, the optional `sky-alerts` worker reads recent sightings independently of the recorder. The worker has its own watch list and no access to visitor preferences. It sends an HTTPS JSON POST with id, event, hex, flight, reg and ts. The receiver should deduplicate the Idempotency-Key. Delivery retries after 5, 30 and 120 seconds and refuses redirects.

On systemd, install the supplied service alongside the other units. Store these settings in a root-owned mode 0600 file at `/etc/sky-alerts.env`, with your own HTTPS destination.

```text
SKY_WEBHOOK=https://example.invalid/sky
SKY_WATCH=VT-ABC,SKY123,800001
SKY_COOLDOWN=900
```

After configuring the destination, run `sudo systemctl enable --now sky-alerts.service`. Disable it with `sudo systemctl disable --now sky-alerts.service`. The standard installation leaves it disabled. For containers use the same Sky image with the command `python -m sky.alerts`, a private environment file and the same archive volume mounted at `/var/lib/sky`. Give only this worker the webhook settings. It stores its delivery queue in `alerts.json` beside the database.

## Benchmarks

Run from the indicated subdirectory after installing dependencies and building the client.

```sh
# apps/backend
uv run --locked benchmark.py --sessions 10000
uv run --locked benchmark.py --sessions 200000
uv run --locked benchmark.py --sessions 1000000

# apps/sky
node benchmark.mjs
node test-archive.mjs
```

The database benchmark uses synthetic in-memory rows and checks result parity. The smallest run also measures four concurrent replays alongside health checks. The browser benchmark starts a loopback preview and measures cold list layout and Playwright detection at 2, 50, 500 and 2,000 aircraft with WebGL disabled. Set CHROMIUM_PATH for a system Chromium installation. GitHub Actions uploads JSON Lines reports. Compare timings on the same hardware and validate map interactions on real phones before promoting a release.
