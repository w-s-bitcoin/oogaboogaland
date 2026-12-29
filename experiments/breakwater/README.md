# Breakwater

A single-player Three.js coast reached through the ₿IFRÖST Map. This is the unofficial reference land on the personal fork. The SDK brings in the visitor, including camera mode, movement, clothing, effects and eligible pet control. Breakwater supplies the pier, sunset, bell, collision rules and practice gear.

## Play the example

Face the bell and press **T**, the left bumper or **Dash** to sprint along the pier. A dash that finishes within reach rings the bell. **Enter** or the bell button starts a guided walk from farther away. Up close, hold and release to swing. The Ooga’s own signature still has its regular shortcut.

From the root of the `codex/three-land` checkout with Node 22, npm, tar, curl and Python 3 available, run

```sh
npm run build
node experiments/breakwater/build.mjs --bifrost
python3 -m http.server 8159 --bind 127.0.0.1 --directory untracked/breakwater/play
```

Open [₿IFRÖST](http://127.0.0.1:8159/). Use **Menu → Map** or **I**, then **Places → Independent lands → Breakwater → Visit Breakwater**. Walk to the bell, try first person and use **← ₿IFRÖST**. The host keeps the original chamber open and accepts a validated camera view when you return. Reentering starts a fresh visit.

You can also open [Independent lands](http://127.0.0.1:8159/x/) or [Breakwater with your Ooga](http://127.0.0.1:8159/x/breakwater) directly. Reloading the land starts a new visit.

### Preview travel consent

After the OBL build, run `node experiments/breakwater/build.mjs --travel` for a separate [local directory](http://127.0.0.1:8160/x/). You can supply the same character, profile and extra land options as the static demo. The command serves only the current preview and installed releases on loopback. Stop it with Ctrl+C.

Open a destination. **Visit as my Ooga** uses the selected local character. **Play as guest** supplies a standard Ooga without your appearance or equipment. Cancel returns to the chamber or Map before the game loads. Back, Forward and reload never reuse a decision. See the [travel contract](../player-sdk/BUILDERS.md#local-travel-consent) for the limits of this offline demonstration.

Choose **Walk to the bell** with your left hand free to carry a lantern. It stays level as the hand swings. Ring the bell or choose **Stop walking** to put it away. The [lamp](ooga-three.js) uses the SDK's [attachment points](../player-sdk/README.md#attach-a-prop).

The first build downloads and verifies Three.js and the [coast assets](coast-assets.json). The local pages are large and can contain your fixture data. Keep the generated files local.

### Test account travel

For the opt-in [OBL Worker path](../../docs/auth-and-presence.md#independent-land-visits-on-the-personal-fork), build the host and run the local sign-in contract from the repository root.

```sh
npm run build
npm run build:worker-data
node experiments/breakwater/build.mjs --accounts
node --test worker/test/land-travel.test.mjs
```

The contract uses an in-memory database with the OBL migrations and simulated GitHub responses. It needs no live credentials. The build accepts the usual `--land=../bell-tower/ooga/connected` option. It rejects offline character, profile and `--travel` overrides.

The output in `untracked/breakwater/accounts/play` needs an OBL host with same-origin `/auth/` and `/api/` routes for account visits. Serve only the current release files, verify their content hashes and apply the generated `_headers` policy to game responses. A static file server alone cannot authorize an account. These large single-file previews are local development artifacts.

The operator reviews each release and its source before installing the matching entries from `accounts/catalog.json` as the `LAND_TRAVEL_CATALOG` object. Keep that file outside the served directory. The Worker requires the OBL sign-in configuration, `SITE_ORIGIN`, migrated `DB` including `0058_land_travel.sql`, a `LAND_TRAVEL_LIMITER` rate limit binding and a separate random `LAND_TRAVEL_KEY` secret (32 random bytes encoded as base64url). Enable with `LAND_TRAVEL="1"` only on the configured test host. Keep the key stable for returning visitors. No deployed environment is enabled by this build.

## Build your own

Start with the **[builder guide](../player-sdk/BUILDERS.md)**. The [player SDK reference](../player-sdk/README.md) covers movement, equipment, character updates, the standalone fitting room and asset credits.

- [land.json](land.json) supplies the Map entry. [build.mjs](build.mjs) puts this land through the same installer as a builder package, with additional baked assets for the coast.
- [game.js](game.js) calls `connectOogaLand` for a visit. Look for `load`, `walkable` and `frame` for player setup, collision and drawing.
- [breakwater.js](breakwater.js) builds the world. [ooga-three.js](ooga-three.js) shows how a land can supply its own melee tool.
- [directory.js](directory.js) provides the offline Ooga. The [host](../player-sdk/land-host.js) runs in OBL. Neither belongs in a builder's game.
