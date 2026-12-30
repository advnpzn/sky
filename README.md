# Sky

Sky is a self-hosted flight tracker for a single ADS-B receiver. Watch nearby aircraft, search past sightings and replay recorded tracks from a local SQLite archive.

[Live map](https://sky.advnpzn.dev/) | [Docker](#run-with-docker) | [Run locally](#run-sky-locally) | [Deployment guide](SKY.md) | [Receiver setup](deploy/receiver/README.md)

[![Recorded flight GIA951 near Puducherry on the Liberty map with its aircraft photo, recorded track, altitude, speed and replay controls](docs/screenshots/replay-liberty.png)](docs/screenshots/replay-liberty.png)

[Replay GIA951](https://sky.advnpzn.dev/?session=47&at=1798614182) on the public receiver. Select any screenshot for a full-size view.

| Live (Dark) | Flight history (Bright) |
| :---: | :---: |
| [![Live IGO7501, recent flights and the coverage heatmap on Dark](docs/screenshots/live-dark.png)](docs/screenshots/live-dark.png) | [![Searchable flight history with date filters and aircraft thumbnails on Bright](docs/screenshots/history-bright.png)](docs/screenshots/history-bright.png) |
| **Aircraft directory (Positron)** | **Receiver statistics (Fiord)** |
| [![Aircraft directory listing registrations, types and sightings on Positron](docs/screenshots/directory-positron.png)](docs/screenshots/directory-positron.png) | [![Receiver statistics with a peak traffic chart and coverage heatmap on Fiord](docs/screenshots/statistics-fiord.png)](docs/screenshots/statistics-fiord.png) |

<details>
<summary>Sky on mobile</summary>

| Live map | Flight replay | Aircraft details |
| :---: | :---: | :---: |
| [![IGO7501 on the mobile map with the altitude key and distance scale below the Sky logo](docs/screenshots/mobile-live.png)](docs/screenshots/mobile-live.png) | [![XAX701 and its recorded track with playback controls on a phone](docs/screenshots/mobile-replay.png)](docs/screenshots/mobile-replay.png) | [![Expanded aircraft details and flight measurements on a phone](docs/screenshots/mobile-detail.png)](docs/screenshots/mobile-detail.png) |

</details>

Maps by [OpenFreeMap](https://openfreemap.org/) and [OpenMapTiles](https://openmaptiles.org/), with data from [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). Aircraft photos via [Planespotters](https://www.planespotters.net/), credited in the screenshots.

## Explore Sky

- **Live** shows positions, trails, altitude, speed and a searchable aircraft list.
- **History** lets you search by map area, browse recorded days, compare up to three flights and export CSV, GeoJSON or GPX.
- **Aircraft** groups visits by ICAO address. Save favorites locally and optionally load credited photos and reported routes.
- **Statistics** shows traffic, message rates, coverage and gaps in reception.

See [Archive, performance and alerts](docs/archive.md) for the optional upgrade of existing databases, local watchlists, private webhooks and benchmark commands.

## Run with Docker

With Docker Compose and a decoder writing to `/run/readsb`, run this from the repository root on Linux AMD64 or ARM64.

```sh
docker compose up --build -d --wait
```

Open [Sky on localhost](http://127.0.0.1:8787/). Compose starts the UI, API and recorder with a read-only feed and a persistent SQLite volume. See the [container guide](docs/containers.md) for other feed paths, image builds, GHCR releases and backups.

## Run Sky locally

Use Linux with Bash, Python 3.13 managed by [uv](https://docs.astral.sh/uv/), and Node.js 24 or newer with npm. The installer uses pnpm if available, otherwise it runs pnpm 10.34.10 through npx. The recorder needs at least 10 GiB of free disk space to start recording.

Start a decoder such as [readsb](https://github.com/wiedehopf/readsb) that writes a fresh `aircraft.json` every second. Sky reads the live snapshot directly from disk.

```sh
git clone https://github.com/advnpzn/sky.git
cd sky
./install.sh
./start.sh
```

Open [localhost:8787](http://127.0.0.1:8787/). Press Ctrl+C to stop the server and recorder. These commands run as your own user. They leave the radio, system services and web server configuration alone.

Sky reads `/run/readsb/aircraft.json` by default. For another decoder directory or a persistent data volume, run

```sh
SKY_FEED=/path/to/decoder SKY_DATA=/path/to/archive SKY_PORT=8787 ./start.sh
```

By default the archive stays in `.sky-data/sky.db` in this checkout. Back up that folder before removing the checkout. Use a separate archive for development and keep it outside the web build. Run only one recorder per archive.

## Deployment

The local server binds to loopback. Anyone who can reach the HTTP service can search the entire retained archive. Review access before exposing it publicly. Aircraft photos and routes use external services and can be disabled in Settings. The base map uses OpenFreeMap.

For automatic startup and scheduled backups on Debian, see the [managed installation](SKY.md#managed-installation). Registration, aircraft type and operator details depend on the decoder feed.

## Project layout

| Path | Purpose |
| --- | --- |
| [apps/sky](apps/sky) | Svelte 5, TypeScript, MapLibre, native web controls and Vite |
| [apps/backend](apps/backend) | Python recorder, SQLite archive and read-only FastAPI endpoints |
| [deploy](deploy) | Systemd services, backups and Pi installation |
| [deploy/receiver](deploy/receiver) | stream1090, readsb and Flightradar24 integration |

See [build and test](SKY.md#build-and-test) for development commands and browser tests.

## License

Sky is licensed under the [GNU General Public License, version 3](LICENSE). Bundled assets include their own license files in [apps/sky/public](apps/sky/public).

For observation only. Do not use Sky for navigation or separation of aircraft.
