# Sky operations guide

See [Run Sky locally](README.md#run-sky-locally) to get started. For automatic startup, use [Docker Compose](docs/containers.md) or the managed installation below.

The [archive guide](docs/archive.md) covers search and statistics indexes, migration and rollback, diagnostics, optional watch alerts, comparisons, exports and performance reports.

## Standalone mode

Run `./install.sh` from the repository root to install locked dependencies, run the backend and frontend tests and build the web application. Run it again after updating the checkout. The installer needs no root privileges. It never starts a receiver or replaces system files.

Run `./start.sh` for a local session. This starts the recorder and a single Uvicorn process serving the UI, live observations and API. Both stop on Ctrl+C. The launcher only reads the decoder. It does not connect to the SDR or to Flightradar24.

| Variable | Default in start.sh | Purpose |
| --- | --- | --- |
| `SKY_FEED` | `/run/readsb` | Directory containing aircraft.json and optional stats.json |
| `SKY_DATA` | `.sky-data` in the checkout | Private directory for sky.db and its journal |
| `SKY_HOST` | `127.0.0.1` | Standalone server bind address. The image listens on all container interfaces and Compose publishes to host loopback. |
| `SKY_PORT` | `8787` | Port for the local server |

Relative paths start at the repository root. Keep the data directory outside the web build. The web server publishes the aircraft snapshot and a fixed refresh interval. It does not publish the decoder configuration. Sky reads registration, type, description and military status from the optional `r`, `t`, `desc` and `dbFlags` fields. Country labels show the ICAO state allocation for the aircraft address.

Check `curl -fsS http://127.0.0.1:8787/api/v1/health`. A delayed state means the last archived observation is over 20 seconds old. For a local backup, stop the launcher and copy the whole archive directory to another disk. The systemd backup timer described below applies only to managed installations.

## Interface

Sky uses floating navigation, controls and panels over a continuous map. Open **Statistics** to expand the left panel without losing the map position. Drag the right edge of the panel on desktop to set separate widths for statistics and flights. Double-click the edge to restore the default width. Short date ranges show daily peaks, while longer ranges show a calendar. Selecting a live aircraft on the map returns to Live.

Panels and map controls use a soft background blur with translucent fills. Menus have a stronger tint to keep overlapping text legible. **Settings > Appearance > Reduce transparency** makes them solid. Sky respects browser preferences for reduced transparency, increased contrast and reduced motion.

The altitude key matches aircraft colors. The distance scale follows zoom and latitude, in nautical miles for aviation units or kilometers and meters for metric. Toggle either in **Settings > Map**. On phones both guides sit below the Sky logo. When the map is short, they move to its lower edge to leave room for zoom and replay controls. **Settings > Keyboard shortcuts** lists keys and their actions.

On phones, Live opens with the map filling the space between the header and navigation. Tap **Live aircraft** to open the list or drag the button up for a partial view. Drag the panel handle down or tap the down arrow to hide it. Reopening the panel preserves the selected flight and playback position.

Open **Map layers** to choose Positron, Bright, Liberty, Dark or Fiord from [OpenFreeMap](https://openfreemap.org/quick_start/). The choice is saved locally. Turn on **Match theme** to follow Sky's appearance with Liberty in light mode and Dark in dark mode. Navigation closes the layers popover and reveals the requested panel.

Settings opens below the gear and the calendar opens beside its field on desktop. Both slide up from the bottom on narrow screens. The repository link in About uses [GitHub's Octicons mark](https://github.com/primer/octicons) under the MIT license in `apps/sky/public/Octicons-LICENSE.txt`.

The compass follows the map bearing. Tap it to return to north. Sky respects reduced motion. Map credits appear briefly at startup. The full provider and license links are always available in **Settings > About Sky**.

Press and slide across tabs or grouped buttons to preview a choice. Release to select it or move outside to cancel. On touch screens, hold a dropdown briefly to slide to an option. Sliders follow the pointer continuously and settle on the closest step. Supported devices use separate vibration patterns for options, slider steps and endpoints.

Touch browsers with vibration support have a **Haptic feedback** preference. On iPhones with WebKit switch support, **Switch haptics** uses native switches so the browser can provide feedback on direct taps. The hardware and the device's system settings determine whether feedback is felt.

Choose System, Light or Dark in **Settings > Appearance**. Sky uses a single blue accent for navigation, switches, playback and selected aircraft. Aircraft altitude, warning and map colors retain their operational meaning.

Sky follows [Apple Design Resources](https://developer.apple.com/design/resources/) for its visual hierarchy and interactions. The web theme in `apps/sky/src/ui/theme.css` uses the system font on Apple platforms. Inter is bundled for other devices, with its license in `apps/sky/public/Inter-OFL.txt`. Other scripts fall back to the device fonts. Sky draws its own line symbols in `src/ui/Symbol.svelte`.

Use **Settings > Time and units** to select 12-hour or 24-hour time, device time, UTC or a searchable time zone, and aviation or metric units. **Settings > Precision** sets altitude, speed (including vertical speed) and track angle independently to whole numbers or one or two decimals. Clock precision ranges from minutes to milliseconds. These choices are saved on this browser. Rounding happens after unit conversion. Showing fractional seconds does not increase the precision of archived observations.

Live symbols move between received positions over at most 2.5 seconds. Replay follows the recorded timestamps. Neither mode predicts future positions. Movement skips implausible jumps, session boundaries and intervals longer than 30 seconds. Reduced motion turns off animation between updates.

The Svelte controls in `src/ui` use Bits UI for menus, calendars and dialogs, with native checkbox and range inputs. History uses the selected time zone and clock format, with minute resolution in the picker. Statistics includes both selected days in the chosen time zone. The daily traffic grid is labeled in UTC. Choose **Done** to apply a date or **Cancel** to discard edits. Use the arrow keys to navigate, Enter to select and Escape to close. Altitude colors stay consistent across themes.

## Playback performance

The JavaScript replay reader uses a binary search on the ordered archive to find the start of its 60-second lookback. For windows with 16,384 to 1,048,576 observations, the worker also packs timestamps and aircraft IDs. Sky loads a WebAssembly reader in the background for repeated seeks. Normal playback starts in JavaScript and continues there if the optional module cannot load. Both readers keep the latest observation per aircraft in first-seen order.

The compiled reader ships alongside its source. After editing `apps/sky/src/replay/seek.wat`, regenerate it with WABT from `apps/sky` using `wat2wasm src/replay/seek.wat -o src/replay/seek.wasm`. Run `pnpm test` to compare the readers.

## Build and test

From the checkout root, run

```sh
cd apps/backend
uv sync --locked --python /usr/bin/python3
uv run pytest -q
uv run ruff check sky tests
cd ../sky
pnpm install --frozen-lockfile
pnpm check
pnpm test
pnpm build
CHROMIUM_PATH=/usr/bin/chromium node test-browser.mjs
CHROMIUM_PATH=/usr/bin/chromium node test-mobile.mjs
```

For development, first run `./start.sh` from the repository root. In another terminal run `pnpm dev` in `apps/sky`. Vite proxies live data and the API to port 8787. Use a separate archive for testing. The browser tests above provide simulated data. To test an active installation set `SKY_URL=http://127.0.0.1:8787/` and `SKY_FLIGHT` to a recorded callsign and run `pnpm e2e`. Use `node benchmark.mjs` to measure time to the first list row with simulated traffic.

## Managed installation

The systemd installer targets a dedicated Debian 13 host with a working decoder, Python 3.13 at `/usr/bin/python3`, curl, sudo, uv and Node.js 24 or later. Check `/run/readsb/aircraft.json` is readable by the service account. For an optional RTL-SDR setup, see the [receiver guide](deploy/receiver/README.md).

Run from the repository root as the administrator with sudo access. The installer replaces the Sky unit files and restarts the Sky services. Use a separate host or the local launcher if another deployment already manages those services.

```sh
./install.sh
deploy/install.sh
curl -fsS http://127.0.0.1:8787/api/v1/health
```

The installer creates a dedicated sky-archive user and a release directory under /opt/sky. The /opt/sky/backend symlink selects the active release. The recorder and daily backup timer use /var/lib/sky. The UI and API share 127.0.0.1:8787. For another decoder directory, add a systemd override with `Environment=SKY_FEED=/absolute/path` under `[Service]` for both sky-recorder and sky-api. Reload systemd and restart both services after editing. Keep live data, the entry page and the API uncached when using a reverse proxy.

For an update run the same commands after obtaining the new source. Existing data stays outside the release directory. The installer runs a backup before switching an existing managed installation. To roll back a compatible release, restore the previous /opt/sky/backend symlink, restart sky-api and sky-recorder and verify the health timestamp advances.

## Data and maintenance

Sky archives observed flight sessions, including detections without positions. Times in the API are Unix seconds in UTC. The UI renders local time. The recorder samples the live decoder once per second. The snapshot timestamp is the observation time. Repeated position and telemetry combinations are skipped. A gap of 15 minutes starts a new session. A session describes receiver contact, not a whole journey. Historical route and arrival guesses are not recorded. Outages leave gaps in the recorded tracks.

All archived records are publicly readable. The API listens on loopback only and provides no write routes. With **Aircraft photos and routes** enabled, visible tiles and aircraft details request Planespotters thumbnails for previously observed identifiers. The browser shares photo metadata across views, prioritizes the selected flight and skips queued tiles that have scrolled out of view. Each photographer credit links to the original photo. Selecting a live aircraft can also request a reported route by callsign from ADSBdb. The Settings panel disables both features locally. Configure the default center and provider flags in apps/sky/public/sky-config.json before building. Receiver coordinates are not inferred. Preferences and saved aircraft are local to the browser.

```sh
systemctl status sky-recorder sky-api sky-backup.timer
journalctl -u sky-recorder -u sky-api -n 50
sudo du -sh /var/lib/sky /opt/sky
df -h /var/lib/sky
sudo systemctl start sky-backup
```

On the managed Pi the archive lives in /var/lib/sky/sky.db. The writer uses APSW and WAL. The backup timer runs at 03:15 local time, checks the snapshot and retains three complete files in /var/lib/sky/backups. Copy verified snapshots to another disk for hardware failure protection. Recording pauses below 10 GiB free and resumes at 20 GiB. Backups require a further database-sized allocation above 20 GiB. There is no automatic track expiry. Retire old software releases separately from the archive.

To restore, stop sky-recorder, sky-api and sky-backup.timer. Wait for any running sky-backup job to finish. Move the existing database, WAL and SHM files together to a recovery directory. Install one verified snapshot as /var/lib/sky/sky.db with owner and group sky-archive and mode 0640. Restart the recorder, API and timer. Verify the health timestamp advances and historical searches return expected data. Retain the recovery directory until verified.

## API examples

The endpoints below take GET requests under /api/v1. Search pages return items and more. Pass the last id as before to fetch another page. Time ranges include start and exclude end.

- /health and /history/availability report the recording watermark and recent gaps.
- /aircraft?q=VT and /aircraft/8013fd/sessions search aircraft and contact sessions.
- /flights?q=IGO and /flights/1 expose recorded sessions and events.
- /flights/1/track returns up to 5000 points per page. Continue with after set to the last timestamp.
- /playback?start=1798555988&end=1798556200 accepts windows of up to 900 seconds. Continue with after and sid from the last record.
- /statistics/summary, /statistics/receiver and /statistics/traffic accept start and end. Summary counts sessions starting within the period. Receiver samples include up to 360 recent entries. Coverage uses all-time 0.05 degree cells at /statistics/coverage.
