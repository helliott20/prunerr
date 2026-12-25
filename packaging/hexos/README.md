# HexOS

HexOS lists curated apps from one repository,
[eshtek/hexos-app-catalog](https://github.com/eshtek/hexos-app-catalog). Each app
is a JSON install script, plus TypeScript hooks for anything that runs after the
install. This folder holds Prunerr's, ready to copy across.

| File | Goes to | What it is |
|---|---|---|
| `prunerr.json` | `prunerr.json` | The install script: image, port, data folder, and the links |
| `prunerr/connect.ts` | `prunerr/connect.ts` | The links' code |
| `prunerr/icon.svg` | `prunerr/icon.svg` | Store icon (same as `assets/icon.svg`) |

Prunerr isn't in the TrueNAS catalog, so the script is a custom app
(`"custom": true`): it names the image itself, pinned by tag and digest as the
catalog requires.

## What the install does

- Runs `helliott20/prunerr` on port **30393** (HexOS moves it if that's taken),
  with its database in `ApplicationsPerformance/prunerr/data`, owned by the
  TrueNAS `apps` user (`PUID`/`PGID` 568).
- Sets `PRUNERR_API_KEY` to a secret HexOS generates (`$RANDOM_STRING(48)`) and
  keeps across updates. Prunerr 1.11+ asks for a key from anything outside the
  local network, and HexOS can reach it through Docker's gateway, which doesn't
  count as local, so the links read this key from the app's values and send it.
  Prunerr's Settings shows the key as set by the variable and turns off
  Regenerate.
- Offers **Works with** links for Sonarr, Radarr, Plex, Jellyfin, Emby, Seerr
  and Tautulli. HexOS shows them as pairings when either app is installed, on
  Prunerr's Connections tab, and in the install picker.

## What each link does

Every link reads the other app's address and key itself, asks Prunerr to test
them from its own container (`POST /api/settings/test/:service`), then saves
them with the same request the Settings page sends (`PUT /api/settings`) and
reads them back. Every call to Prunerr carries its `X-Api-Key`.

| Link | Where the key comes from |
|---|---|
| Sonarr, Radarr | `config.xml`. Works for every copy: the first fills Prunerr's main slot while it's empty, later copies become extra instances |
| Plex | `Preferences.xml` (`PlexOnlineToken`), so Plex must be claimed first |
| Jellyfin, Emby | Signs in as an administrator once and makes an API key named "Prunerr" (reused on later runs). Uses the sign-in the owner chose in a HexOS collection, or asks |
| Seerr | `settings.json`, saved as Prunerr's Overseerr connection |
| Tautulli | `config.ini` |

Things a link never does:

- Replace a Sonarr or Radarr someone set up by hand. That one keeps the main
  slot and the HexOS one is added beside it.
- Switch Prunerr to a different kind of media server without asking first.
- Touch settings that `CONFIG_FROM_ENV` locks. It stops and says why.

## Testing before the PR

The catalog asks for a real install first, through **Expert Mode → Apps →
Custom Install** on a HexOS box. Custom Install doesn't read hook files from
the catalog, so for that test paste a copy of `prunerr.json` whose hooks carry
the code inline (`scriptContent` in place of `script`). This prints one:

```bash
node packaging/hexos/inline-hooks.mjs > prunerr-custom-install.json
```

Install Prunerr from it, then Sonarr, Radarr and the rest from HexOS as usual,
and run each link from Prunerr's Connections tab.

What has been checked from this repo:

- Every link was run against a real Prunerr 1.11 build with local access
  switched off (`PRUNERR_LOCAL_NETWORKS` set to a network the test wasn't on),
  so only the API key got it in, with fake Sonarr (two copies), Radarr, Plex, Jellyfin, Emby, Seerr and Tautulli: first runs,
  reruns, a second Sonarr copy, a wrong Jellyfin password, and switching
  media servers (accepted, declined, and skipped).
- `connect.ts` type-checks against the catalog's `_lib/hook_context.ts`.
- The script was checked by hand against the catalog validator's rules
  (`_lib/validate.ts`). The catalog's CI runs the validator itself on the PR.

## Submitting

1. Fork `eshtek/hexos-app-catalog`.
2. Copy `prunerr.json` to the repo root and the `prunerr/` folder beside it.
3. Add a row to the catalog README's app table, in alphabetical order:
   `| [Prunerr](prunerr.json) | Clears out media nobody watches from Sonarr & Radarr |`
4. Run `cd _lib && bun install && bun run validate`.
5. Open a PR. The catalog asks for what the app does, any special requirements
   (none here), and what the hooks do. The tables above cover all three.

Optional, as a follow-up PR: add Prunerr to the "Media library" collection
(`_collections/media-management.json`) so it's offered when people set up
Sonarr and Radarr together.

## On each release

`scripts/check-pinned-tags.mjs` fails CI when this pin disagrees with the
CasaOS and TrueNAS ones, or when its digest isn't the tag's real digest. On
each release:

1. In `prunerr.json`, set `app_values.image.tag` to `<version>@<digest>` (the
   digest is on the tag's Docker Hub page) and `metadata.version` to `<version>`.
2. Bump `script.version` (the catalog refuses a changed script without it) and
   update `script.changeLog`.
3. Copy the files to the catalog fork and open a PR.
