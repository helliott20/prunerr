<p align="center">
  <img src="assets/banner.svg" alt="Prunerr — Prune what nobody watches. An intelligent media library cleanup tool for your homelab." width="100%">
</p>

<p align="center">
  <strong>Intelligent media library cleanup for Plex, Sonarr, and Radarr</strong>
</p>

<p align="center">
  <a href="https://hub.docker.com/r/helliott20/prunerr"><img src="https://img.shields.io/docker/pulls/helliott20/prunerr?style=flat-square&color=0db7ed" alt="Docker Pulls"></a>
  <img src="https://img.shields.io/github/license/helliott20/prunerr?style=flat-square" alt="License">
  <a href="https://github.com/helliott20/prunerr/releases"><img src="https://img.shields.io/github/v/release/helliott20/prunerr?style=flat-square&color=brightgreen" alt="Release"></a>
  <a href="https://forums.unraid.net/topic/196929-support-prunerr-media-library-cleanup-tool/"><img src="https://img.shields.io/badge/Unraid-Community%20App-orange?style=flat-square" alt="Unraid"></a>
</p>

<p align="center">
  <a href="https://github.com/helliott20/prunerr/wiki">Wiki</a> &bull;
  <a href="https://github.com/helliott20/prunerr/wiki/Installation">Install</a> &bull;
  <a href="https://github.com/helliott20/prunerr/wiki/API-Reference">API</a> &bull;
  <a href="https://forums.unraid.net/topic/196929-support-prunerr-media-library-cleanup-tool/">Unraid Forum</a>
</p>

---

If you run a media server, you know the pain. Your library keeps growing, nobody watches half of it, and you're constantly running out of disk space. Prunerr sits between your media server and your *arr apps and figures out what's worth keeping.

Works with **Plex**, **Jellyfin** and **Emby**.

You set up rules like "delete movies nobody's watched in 6 months that are over 20GB" and Prunerr handles the rest. Everything goes through a deletion queue first, so nothing gets removed without you knowing about it.

<p align="center">
  <a href="https://prunerr.media/assets/prunerr-brag.mp4">
    <img src="assets/brag-poster.jpg" alt="Prunerr — Reclaim disk space. Keep what you watch. Click to watch a 20-second overview." width="900">
  </a>
  <br>
  <sub>▶ 20-second overview: a full disk, a rule in plain English, a queue with a grace period, and the space coming back.</sub>
</p>

## Features

- **Rules Engine** &mdash; 28 condition fields across quality, ratings, watch history, collections, and metadata. Three ways to build rules: templates, natural language, or a full nested condition editor with live preview. [More &rarr;](https://github.com/helliott20/prunerr/wiki/Rules-Engine)

- **Collections** &mdash; Syncs movie collections from Radarr. Protect entire collections to prevent cleanup, or queue them for bulk deletion. [More &rarr;](https://github.com/helliott20/prunerr/wiki/Collections)

- **Smart Deletion** &mdash; Grace periods, four deletion actions (unmonitor, delete files, full removal, etc.), Seerr request resets, and a review queue. Nothing gets deleted without your say-so. [More &rarr;](https://github.com/helliott20/prunerr/wiki/Deletion-Management)

- **Dashboard** &mdash; Library stats, storage trends, service health monitoring, upcoming deletions, and recommendations at a glance.

- **Plex, Jellyfin or Emby** &mdash; Pick your media server in Settings, or set `MEDIA_SERVER_TYPE`. Rules, scanning and deletion work the same whichever you use. [More &rarr;](https://github.com/helliott20/prunerr/wiki/Installation)

- **Per-User Watch History** &mdash; Read directly from your media server, or integrate Tautulli or Tracearr (both Plex-only) to track who watched what. Build rules around specific users' watching habits.

- **API** &mdash; Full REST API with key authentication for scripts, automation, and mobile apps like nzb360. [More &rarr;](https://github.com/helliott20/prunerr/wiki/API-Reference)

## Quick Start

```bash
docker run -d \
  --name prunerr \
  -p 3000:3000 \
  -v /path/to/data:/app/data \
  -e PLEX_URL=http://your-plex-server:32400 \
  -e PLEX_TOKEN=your-plex-token \
  -e SONARR_URL=http://your-sonarr:8989 \
  -e SONARR_API_KEY=your-sonarr-api-key \
  -e RADARR_URL=http://your-radarr:7878 \
  -e RADARR_API_KEY=your-radarr-api-key \
  helliott20/prunerr:latest
```

For **Jellyfin** or **Emby**, swap the two Plex variables for:

```bash
  -e MEDIA_SERVER_TYPE=jellyfin \
  -e JELLYFIN_URL=http://your-server:8096 \
  -e JELLYFIN_API_KEY=your-api-key \
```

Use `MEDIA_SERVER_TYPE=emby` for Emby; both share the `JELLYFIN_*` variables. On Jellyfin, install the
**Playback Reporting** plugin for full watch history — without it Jellyfin only keeps the most recent play
per item, so repeat views collapse into one.

These variables fill in **Settings** the first time Prunerr starts; after that you
manage connections in the UI. If you'd rather your compose file stayed the source
of truth, add `-e CONFIG_FROM_ENV=true`: every service variable you set is then
re-applied on each start and its fields in Settings are read-only.

Prunerr always asks people outside your network for a password. The first time you
open it, you choose whether to ask on your own network too. Until someone has
chosen, Prunerr stays locked for everything but the API key. You can change that,
the password and the list of networks in **Settings → System**, or set them on the
container:

| Variable | What it does |
|----------|--------------|
| `PRUNERR_ASK_PASSWORD` | `outside` (only people outside your network) or `everywhere` |
| `PRUNERR_LOCAL_NETWORKS` | Networks that count as yours, e.g. `192.168.1.0/24,10.8.0.0/24`, and names you open Prunerr by, e.g. `prunerr.example.com`. `private` stands for all private ranges (the default) and `tailscale` for Tailscale and Headscale |
| `PRUNERR_PASSWORD` | The password. Also how you reset a forgotten one |

A variable wins over Settings, which then shows it as read-only. If you use
`CONFIG_FROM_ENV` or `PRUNERR_PASSWORD`, Prunerr applies what you choose on first
open straight away, and shows a reminder until the variable is set too.

Scripts outside those networks send the API key in an `X-Api-Key` header. Make one
with **Regenerate** in **Settings → System**, which shows it once, or set your own
with `PRUNERR_API_KEY`.

**Saved keys are never shown.** Prunerr doesn't send the keys, tokens and webhook
links you save back to the browser, and leaves them out of exports and backups. A
saved key is only used with the address it was saved for, so changing the address
to another server means entering the key again. After restoring on a new install,
Prunerr lists the connections that need theirs.

Prunerr also asks for the password on your own network when it can't tell where
you are:

- You open it by a public domain name, even one that points to a local address.
- Docker hides your address, as Docker Desktop does. If nothing outside your
  network can reach Prunerr, you can add the address shown in Settings to the list.
- You use Tailscale or Headscale, which share their addresses with some internet
  providers. See below to let it in.

**Tailscale and Headscale.** Any one of these lets your devices in without a password:

- On first open at home, tick **I use Tailscale or Headscale**.
- On first open over Tailscale, choose **Don't ask for one here**. This works for 15
  minutes after Prunerr starts, so a stranger can't claim it. After that, restart
  the container.
- Later, in **Settings → System**, use **Add Tailscale / Headscale**, or sign in over
  Tailscale and use **Stop asking here**, which also covers Docker hiding your address.
- In the environment, set `PRUNERR_LOCAL_NETWORKS=private,tailscale`.

If you open Prunerr by a full name, like `tower.tail1234.ts.net` or a Headscale
domain, add that name to the list too.

A reverse proxy or tunnel must pass on the visitor's address (`X-Forwarded-For`),
which most do but a bare nginx `proxy_pass` does not. Without it, visitors from the
internet can look local, so choose **Everywhere** if you aren't sure.

If a reverse proxy already handles login (Authelia, Authentik, Cloudflare Access),
`-e AUTH_DISABLED=true` turns Prunerr's own sign-in off. Anyone who can reach the
port directly then has full control, so make sure only the proxy can.

Prunerr is also packaged for the places self-hosters actually install things:

| Platform | How |
|----------|-----|
| **Docker Compose** | [`docker-compose.yml`](docker-compose.yml) in this repo |
| **Unraid** | Community Applications store &mdash; search "Prunerr" |
| **CasaOS** | App Store, or import [`packaging/casaos`](packaging/casaos) via Custom Install |
| **TrueNAS** | Apps &rarr; Install via YAML, using [`packaging/truenas`](packaging/truenas) |
| **Portainer** | App template &mdash; see [`packaging/portainer`](packaging/portainer) |

See the [Installation guide](https://github.com/helliott20/prunerr/wiki/Installation) for full details.

### Beta channel

`helliott20/prunerr:beta` is rebuilt from the `beta` branch as changes land, if
you want to try features before they are released. On Unraid, pick **Beta** from
the template's branch list; elsewhere, point the image at `:beta` instead of
`:latest`. Back up your database first — beta builds can include schema
migrations, and downgrading is not supported.

## Integrations

| Service | Purpose | Required |
|---------|---------|----------|
| **Plex** / **Jellyfin** / **Emby** | Media server &mdash; library data, watch status | One required |
| **Sonarr** | TV show management | Recommended |
| **Radarr** | Movie management, collections | Recommended |
| **Tautulli** / **Tracearr** | Per-user watch history (Plex only) | Optional |
| **Seerr** | Request management | Optional |
| **Unraid** | Server monitoring | Optional |
| **Discord** | Notifications | Optional |

## Mobile

Prunerr works as a custom web app in [nzb360](https://nzb360.com/) on Android, or in any mobile browser. The UI is fully responsive. See the [Mobile Access guide](https://github.com/helliott20/prunerr/wiki/Mobile-Access).

## Documentation

Full docs are in the **[Wiki](https://github.com/helliott20/prunerr/wiki)**:

- [Installation](https://github.com/helliott20/prunerr/wiki/Installation) &mdash; Docker, Compose, Unraid
- [Configuration](https://github.com/helliott20/prunerr/wiki/Configuration) &mdash; Environment variables and service connections
- [Rules Engine](https://github.com/helliott20/prunerr/wiki/Rules-Engine) &mdash; Building and managing rules
- [Collections](https://github.com/helliott20/prunerr/wiki/Collections) &mdash; Protection and bulk actions
- [Deletion Management](https://github.com/helliott20/prunerr/wiki/Deletion-Management) &mdash; Queue, grace periods, actions
- [API Reference](https://github.com/helliott20/prunerr/wiki/API-Reference) &mdash; Endpoints and authentication
- [Troubleshooting](https://github.com/helliott20/prunerr/wiki/Troubleshooting) &mdash; Common issues

## Security

Please report vulnerabilities privately through
[GitHub's security advisories](https://github.com/helliott20/prunerr/security/advisories/new)
rather than in a public issue.

## Privacy

Prunerr sends one thing outside your network: once a day, a random ID and its
version number, so there's some idea of how many installs are out there.
That's it &mdash; no library data, no settings, no credentials, no hostname,
and no IP address is stored.

Turn it off in **Settings &rarr; System &rarr; Privacy**, or set
`TELEMETRY_ENABLED=false`. Turning it off deletes the random ID.

The exact payload is shown in the UI, and the server that receives it is open
source in [`packaging/telemetry`](packaging/telemetry). Details:
[docs/telemetry.md](docs/telemetry.md).

## Support

- **Unraid Forum:** [Support Thread](https://forums.unraid.net/topic/196929-support-prunerr-media-library-cleanup-tool/)
- **GitHub Issues:** [Report a Bug](https://github.com/helliott20/prunerr/issues)
- **Docker Hub:** [helliott20/prunerr](https://hub.docker.com/r/helliott20/prunerr)

## License

MIT License. See [LICENSE](LICENSE).
