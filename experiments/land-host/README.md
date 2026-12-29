# Independent land host

This unofficial single-player pilot keeps a player's URL, sign-in, consent and return controls on the OBL chamber origin. A separate server delivers one reviewed game file per land hostname. The [builder guide](../player-sdk/BUILDERS.md) describes the four source files and optional assets. [Breakwater](https://github.com/w-s-bitcoin/breakwater) lives in its own repository and uses this same installer.

## Play the example

Use Node 22, npm, tar, curl and Git. From the root of the `codex/three-land` checkout, prepare the host and the separate example. Skip the clone if you already have the matching checkout. Review the source before running any builder's own build command. The following example pins the tested revision.

```sh
npm run build
node experiments/land-host/build.mjs
git clone --branch rock --single-branch https://github.com/w-s-bitcoin/breakwater.git ../breakwater
git -C ../breakwater switch --detach b9ee8a5b28b74916936288d700149102be6a8b25
node ../breakwater/build.mjs . ../breakwater-build --standalone
node experiments/land-host/build.mjs --travel --land=../breakwater-build/ooga/connected --source=breakwater@b9ee8a5b28b74916936288d700149102be6a8b25
```

Open [the directory](http://127.0.0.1:8160/x/) or [Breakwater](http://127.0.0.1:8160/x/breakwater). The local preview uses a public fixture. It has no live login. Press **T** to dash toward the bell, **Enter** for a guided walk and **← ₿IFRÖST** to return. Use a browser that resolves `*.localhost` to loopback. Pass `--port=8162` to use 8162 for the chamber and 8163 for the games. Stop both listeners with Ctrl+C.

For another land, supply its own `--land=path/to/ooga/connected`. Repeat that option for multiple lands. The build installs exactly those packages. Rebuild and restart to change the list. The installer reads regular files without executing builder scripts. Prepare packages separately in an environment without OBL credentials.

## What links a repository to OBL

1. The builder owns the world source and supplies a package. The operator checks its repository, ID, slug and source commit. The optional `--source=<id>@<40-character SHA>` records this review and links to the commit in the Map. The flag cannot establish provenance by itself.
2. The installer assigns the host, embeds the expected chamber origin, and computes the SHA-256 of the assembled HTML. A package cannot specify a hosting URL. Changing the source branch has no effect on a running server.
3. The chamber permits frames only at the installed paths. The [land server](../player-sdk/land-server.mjs) rechecks each release against its filename at startup. Only the matching host and exact path can get those bytes as a frame. A different host, query string, cookie, authorization header or top-level visit is refused. It holds the verified bytes in memory for the lifetime of the preview.
4. The player approves the handoff before the frame exists. The SDK addresses the exact parent and transfers a private channel. The parent accepts one channel from its active sandbox. The player can always close it. A guest gets a standard Ooga and camera view. The directory and ordinary website links stay on their usual routes.

The offline `--bifrost` option is a static developer preview under `untracked/breakwater/play`. It uses the same-origin sandbox without account access. Use `--travel` or `--accounts` for isolated hosting. Keep generated files and offline fitting rooms local.

## Test account travel

The [OBL Worker path](../../docs/auth-and-presence.md#independent-land-visits-on-the-personal-fork) uses the site's existing sign-in and authorization routes. From the fork, after the steps above, run

```sh
npm run build:worker-data
node experiments/land-host/build.mjs --accounts --land=../breakwater-build/ooga/connected --source=breakwater@b9ee8a5b28b74916936288d700149102be6a8b25
node --test worker/test/land-travel.test.mjs
node experiments/land-host/contract.mjs
node experiments/land-host/contract.mjs --three=0.188.0
```

The Worker test uses an in-memory database with the OBL migrations and simulated GitHub responses. The account build rejects local character and profile overrides. It writes three outputs under `untracked/breakwater/isolated/accounts/`.

| Output | Operator |
| --- | --- |
| `play/` | Trusted chamber on `http://127.0.0.1:8164` with the test OBL Worker's same-origin `/auth/` and `/api/` routes. Apply its `_headers`. |
| `games/` | Separate release directory with a private `releases.json` allowlist. Run `node experiments/player-sdk/land-server.mjs untracked/breakwater/isolated/accounts/games` for the loopback game listener on port 8165. Only the approved HTML is served. |
| `catalog.json` | Candidate Worker binding. Keep this file out of both web roots. Check the exact release, domain and repository before enabling it. |

Use a clean host root. Never serve the parent directory. The Worker requires the OBL sign-in configuration, `SITE_ORIGIN`, migrated `DB` including `0058_land_travel.sql`, `LAND_TRAVEL_CATALOG` as an object, a `LAND_TRAVEL_LIMITER` rate limiter and a separate stable secret `LAND_TRAVEL_KEY` (32 random bytes encoded as base64url). Enable with `LAND_TRAVEL="1"` only on the configured test host.

For an operator-run HTTPS test, set `OBL_CHAMBER_ORIGIN` and `OBL_LANDS_ORIGIN` to exact origins without paths. Use a dedicated game domain outside the OBL cookie domain. Route each `<id>` subdomain through a TLS proxy preserving Host to the separate server, specifying its loopback port as the second argument. The game listener needs only the game files and their allowlist. Keep credentials, OBL routes and fallback rewrites off that listener.

This is a local reference implementation. Production still needs a reviewed distribution pipeline for large files, release withdrawal and active revocation, and capacity controls. No deployed environment is enabled by this build.
