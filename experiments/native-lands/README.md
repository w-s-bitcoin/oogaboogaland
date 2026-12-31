# OBL-hosted native lands

This local pilot separates the source and release of two lands. OBL keeps the page, authentication, menus, panels, voice links, movement, saves and release permissions. There is no redirect through `/x/` on these routes.

| Land | Source owner | Entry points | Independently built service |
| --- | --- | --- | --- |
| Valhodl | [Rules Without Rulers](https://github.com/rules-without-rulers) | `/valhodl`, `/valhodl-keep` | Keep scenes and simulation |
| DSB Land | [Yellow](https://github.com/YellowBrokeIt) | `/dsb`, `/dsb-studio` and existing interiors | DSB scenes and the optional rescue game |

The source [allowlist](source.mjs) comes from the native scene groups in OBL's script order and explicit game modules. Shared media, Studio authorization, radio timing and deployment configuration stay in OBL. The current site and Worker use the original paths unless the operator opts in. Ember Den remains separate work.

## Preserve the current player experience

Valhodl ships its own combat profile in the Keep scene group. [Profile v1](../../src/js/keep-combat.js) selects the weapon skin, damage, chain, load behaviour and hit timing for the yard and halls. Keep the profile with the reviewed land sources. The shared crew poses those weapons using the supplied specification. A change to the default visitor primary leaves their chains alone. The `keep combat parity` browser check replays the original cuts, casts, holds and cancellations at every level in both scenes.

Move ownership and hosting without redesigning either land. Start from the current OBL release. The first import rejects changes to native client files. Keep the routes, portals, return paths, loading screens, camera, controls, HUD, maps, menu actions, panels and voice behavior of each destination. Valhodl retains its quests, level and music controls. DSB keeps its venue actions, Studio permissions and playback. Leave Breakwater's visitor prompt, branding, headphones and back button out of both native lands.

The site and land service each identify the same ordered client sources independently of server code. When they match, the browser keeps the site's existing script, stylesheet, lazy media and prebuilt Valhodl terrain. A later reviewed client revision can load its own integrity-checked pair. Test visual or interaction changes separately from the migration.

Compare the same OBL checkout with and without `--native-lands=valhodl,dsb` on desktop and phone. Use the same player and settings. Check entry, the HUD, the open menu and the map in each exterior and interior. Check focused panels, return travel, linked voice and Studio roles with signed-in players on staging before cutover.

## Try it locally

Use Node 22 and the repository's existing Worker tooling. From the OBL checkout, choose a fresh preview directory. The generated configuration uses private services, local data and empty game storage. It needs no GitHub App, account or cloud credentials.

```sh
preview=untracked/native-lands/preview
node experiments/native-lands/local.mjs "$preview"
node scripts/site.mjs "$preview/site" --audio-assets --image-assets --worker-page --page-assets --headers worker/_headers --native-lands=valhodl,dsb
worker/node_modules/.bin/wrangler dev --local --config "$preview/wrangler.json" --config "$preview"/local/valhodl/*/wrangler.json --config "$preview"/local/dsb/*/wrangler.json
```

For offline contracts use `node --test experiments/native-lands/release.test.mjs`. The fixtures cover candidate verification, retention and rollback, a failed service, the native loader, room routing, deletion and simulated storage restarts. For the two-player UI and audio example see [Breakwater](../land-host/README.md#keep-the-obl-menu-and-voice-links).

## Onboard a source owner

1. For a snapshot use `node experiments/native-lands/source.mjs export valhodl`. For a local repository with history, run the command below from a complete OBL checkout with the land files committed. Substitute `dsb` to prepare DSB Land. Use a new private destination for each export.

```sh
node experiments/native-lands/owner-history.mjs valhodl untracked/valhodl-export
node --test untracked/valhodl-export/valhodl/test.mjs
```

   The new repository starts on `rock` with no remote. History includes only the current approved source paths. Earlier names outside that list stay in OBL. Filtering changes commit IDs, so the export drops the original signatures. The receipt in `export.json` beside the repository records both tips. Review retained commit messages, author metadata, licensing and attribution before sharing. The README, credits, license, package manifest, tests, packager and workflow are separate uncommitted files for owner review. The owner commits them before tagging. The first import must match OBL's client and server files byte for byte.
2. The owner enables the read-only OBL Lands App for their public source repository. Confirm the owner and numeric IDs with the [onboarding command](../land-host/README.md#onboard-a-builder-with-obl-lands). Record the exact `login/repository`, numeric `ownerId`, `repositoryId`, `appId` and `installationId` in [owners.json](owners.json) through OBL review. Missing values disable release intake and nonlocal builds.
3. The export includes an [owner release workflow](owner-release.yml). A stable tag such as `v1.0.0` packages the declared regular files and publishes `obl-native.json.gz` in that owner's repository. Coordinate new files and protocol changes with OBL first.

## Review and release one land

Use the [operator runbook](DEPLOY.md) for automatic discovery, checks, independent deployment and rollback. The manual tag import and raw build below are also available for inspection.

1. In a trusted OBL checkout with `OBL_LANDS_APP_ID` and `OBL_LANDS_KEY_FILE` configured, run `node experiments/native-lands/source.mjs prepare valhodl <tag>`. The importer checks the installation, owner, repository, asset digest, commit and individual tagged files. It writes a local review directory under `untracked/native-lands/review/` with the changed files and pin in `tree/`, a review summary and draft PR text. It never runs owner automation or posts a PR.
2. Check that the base source hash still matches. Review the complete diff, pin, client and server behavior and compatibility with older clients. Bring the approved tree into a clean OBL branch through the normal review process. Changes to the shared catalogue, stage, progression or protocol require a coordinated Core release. The files execute as trusted OBL code. A separate Worker cannot sandbox JavaScript running on the OBL page.
3. From the frozen approved OBL checkout run `node experiments/native-lands/build.mjs valhodl staging <approved-source-hash> [previous-build-directory]`. Use the approved ordered source hash from the pin. The build writes a private Worker configuration and `receipt.json`. Keep the checkout fixed until packaging finishes because the generated Worker imports shared modules from it. Retain the previous build to serve its verified CSS and JS to tabs mid-load.
4. For initial installation, expose the scoped RPC entry points through [Core](core.js), then provision the private land Worker and add the receipt's asset and game bindings to Core. The site build selects the land with `--native-lands=valhodl` or `--native-lands=dsb`. Core serves only the manifest and immutable scene pairs through [the gateway](gateway.js). The browser checks integrity and keeps a single revision per visit. Verify direct links, return, link revocation, proximity, saves, a land outage and rollback on staging.
5. For routine compatible releases the [deployment command](deploy.mjs) packages the standalone Worker, checks both directions of save compatibility, retains the previous scene assets and switches only the selected service. Each environment requires explicit promotion. A tag or merge alone leaves both running worlds untouched.

## Operations

Use the [private land controls](../land-host/OPERATIONS.md) to inspect capacity, drain, stop or withdraw a release. Core also forwards version-specific visit and health checks. Keep the operator binding off land Workers. Rehearse the controls and a return to ₿IFRÖST before cutover.

## Game state is a separate cutover

Adding bindings leaves existing game routing in place. A new Durable Object namespace starts empty even with the same game name. [Rehearse the handoff](STATE.md) with populated local stores, interrupted transfers, a fresh restore and a reverse move. The [private migration operator](STATE.md#private-migration-operator) handles one named game, direction and release at a time. The local rehearsal uses synthetic players. Live migration and changes to staging or production routing are still pending.

Only after that rehearsal should an operator set the matching receipt value for `VALHODL_CUTOVER` or `DSB_CUTOVER`. Routing then fails closed on a missing target. Never switch back to a stale store after new writes. Reconcile state before reversing a cutover. Database access stays in OBL through the narrow records and admission methods in [bindings.js](bindings.js).
