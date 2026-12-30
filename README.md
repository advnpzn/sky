# Sky

[Live map](https://sky.advnpzn.dev/) | [Operation and deployment](SKY.md) | [Receiver setup](deploy/receiver/README.md)

Sky is a self-hosted flight tracker for a single ADS-B receiver. Explore nearby aircraft, search previous sightings and replay flights from a local SQLite archive. The map opens full screen on phones, with flight details in a sliding panel.

- **Live** shows positions, trails, altitude, speed and a searchable aircraft list.
- **History** lets you scrub through a flight or replay traffic across the receiver's coverage area.
- **Aircraft** groups visits by ICAO address. Save favorites locally and optionally load credited photos and reported routes.
- **Statistics** shows traffic, message rates, coverage and gaps in reception.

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
