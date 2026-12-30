# Sky in Docker

Run one Sky container per receiver on Linux AMD64 or ARM64. The image contains the web UI, API and SQLite recorder. Your existing decoder, SDR and sharing clients such as fr24feed stay on the host. Sky reads a directory of JSON files and needs no USB device or privileged mode.

## Start with Compose

Install Docker Engine with BuildKit and Docker Compose v2 or newer. Start readsb or another compatible decoder. From a checkout of this repository, run

```sh
test -r /run/readsb/aircraft.json
docker compose up --build -d --wait
curl -fsS http://127.0.0.1:8787/api/v1/health
```

Open [Sky](http://127.0.0.1:8787/). The health check expects the archive to be recording. A fresh feed with zero aircraft is healthy. For another decoder or port, put the relevant values in an untracked `.env` next to `compose.yaml` before starting.

| Compose variable | Default | Meaning |
| --- | --- | --- |
| `SKY_FEED` | `/run/readsb` | Existing host directory containing `aircraft.json` and optionally `stats.json` |
| `SKY_BIND` | `127.0.0.1` | Host IP address that accepts connections |
| `SKY_PORT` | `8787` | Host port mapped to the container's port 8787 |
| `SKY_IMAGE` | `sky:local` | Local image name or a published image reference |

The directory mount is read-only so the decoder can replace snapshots atomically. The container runs as UID and GID 10001. Make the directory traversable and snapshots readable by that account. Compose refuses to create a missing feed directory. If the host recreates the directory itself, run `docker compose up -d --force-recreate` after the decoder starts.

Keep the loopback binding for a local reverse proxy. The live feed and entire archive are readable by anyone who can reach the service. Use a specific host interface only if you want that network to have access.

## Build or load an image

Build for the current machine and test with a disposable feed, loopback port and volume. The smoke test replaces its own container and verifies that recorded flights remain replayable.

```sh
docker build -t sky:local .
./deploy/test-container.sh sky:local
```

For an offline deployment on a machine with the same CPU architecture, export the image, transfer the archive and `compose.yaml`, then load the image on the destination.

```sh
docker save sky:local | gzip > sky-image.tar.gz
# On the destination
docker load -i sky-image.tar.gz
docker compose up -d --no-build --pull never --wait
```

To use Docker directly instead of Compose, use a dedicated volume for this installation.

```sh
docker run -d --name sky --init --restart unless-stopped \
  --read-only --tmpfs /tmp:size=32m,mode=1777 \
  --cap-drop ALL --security-opt no-new-privileges:true \
  -p 127.0.0.1:8787:8787 \
  --mount type=bind,src=/run/readsb,dst=/run/readsb,readonly \
  --mount type=volume,src=sky-archive,dst=/var/lib/sky \
  sky:local
```

## Publish and pull

The [Sky workflow](../.github/workflows/sky.yml) builds and tests images on native AMD64 and ARM64 runners. Only the publish job receives package write access. It uses the repository's GitHub token to publish the tested images to `ghcr.io/<owner>/<repository>` under a shared multi-platform tag.

- Push a stable version tag such as `v1.2.3` to publish `1.2.3` and `latest`.
- A prerelease tag such as `v1.2.3-rc.1` publishes `1.2.3-rc.1` and leaves `latest` unchanged.
- For a manual release, choose **Actions > Sky > Run workflow**, pick a ref and enter the image tag. The default is `edge`.
- Every publication also creates a `sha-` tag with the first 12 characters of the Git commit. Ordinary branch pushes and pull requests only test the images.

After a stable release has been published, use the following commands from the folder containing `compose.yaml`. Set `SKY_IMAGE` in `.env` to keep the choice across sessions. For a private package, authenticate to GHCR before pulling. See [GitHub Container Registry access](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry).

```sh
export SKY_IMAGE=ghcr.io/advnpzn/sky:latest
docker compose pull sky
docker compose up -d --no-build --wait
```

For repeatable deployments, pin a published version or digest. To roll back, select a previous compatible image, pull it and repeat the same command with the existing volume.

## Storage, backups and troubleshooting

New archives have derived indexes enabled. Follow the [archive guide](archive.md) to upgrade or roll back an existing volume and run private diagnostics.

Compose keeps SQLite, its WAL and backups together in the project volume `archive` at `/var/lib/sky`. Keep the Compose project name stable when updating. Use local storage and only one recorder per volume. An existing systemd archive stays separate. Never point both recorders at the same database.

```sh
docker compose ps
docker compose logs --tail 50 sky
docker compose exec -T sky python -m sky.db
docker compose cp sky:/var/lib/sky/backups ./sky-backups
```

The backup command verifies the SQLite snapshot and keeps up to three snapshots in the volume. Schedule the command on the host and copy backups off the device. The systemd timer does not manage Docker volumes. Backups require 20 GiB free plus the database size. Recording pauses below 10 GiB free and resumes at 20 GiB.

Use `docker compose down` to stop Sky and keep the archive. **Adding `--volumes` deletes the archive.** Compose restarts the service after process failure or reboot unless explicitly stopped. If the container is unhealthy, check the feed timestamp, directory permissions and disk space. An unhealthy status alone does not restart the container.
