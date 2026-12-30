# Versioned SDK releases

Use this pilot to stage one reviewed SDK across a registry of independent lands. It runs on an operator machine. It never publishes a GitHub release, edits a builder repo, deploys a Worker or replaces a running room.

## Local Breakwater rehearsal

Use Node 22 and Deno 2. From the SDK checkout, prepare the generated Worker data and a current, multiplayer-capable Breakwater package from the builder's separate checkout. Older solo packages lack the required room declarations. Review the builder's build script and run it separately without OBL credentials. The installer uses the existing verified Three.js archive cache under `untracked/breakwater`.

```sh
npm run build:worker-data
node ../breakwater/build.mjs . untracked/breakwater/shell-build
node --test experiments/land-host/rollout.test.mjs
node experiments/land-host/rollout.mjs release experiments/land-host/breakwater.local.json
node experiments/land-host/rollout.mjs serve experiments/land-host/breakwater.local.json
```

Open [your Ooga](http://127.0.0.1:8204/x/breakwater) and [Tidewalker](http://127.0.0.1:8204/second/x/breakwater). Choose **Join the shared room** and **Visit as my Ooga** in each. Check both appearances, open **Duel**, challenge Tidewalker and respond from the second tab. Return through ₿IFRÖST. Stop the local preview with Ctrl+C.

### Compare combat revisions

Leave the default preview running. Use a second terminal with the same connected package.

```sh
node experiments/land-host/rollout.mjs release experiments/land-host/breakwater-heavy.local.json
node experiments/land-host/rollout.mjs serve experiments/land-host/breakwater-heavy.local.json
```

Open the heavy version as [your Ooga](http://127.0.0.1:8206/x/breakwater) and [Tidewalker](http://127.0.0.1:8206/second/x/breakwater). In each preview accept a duel on the pier, wait out the countdown and tap **V** in reach with the primary equipped. Both visitors should see the target at 83 health in the default preview (combat 3) and 86 in the heavy one. The previews have distinct catalogs and room servers.

## Ship a candidate to the staging directory

1. In a trusted checkout, finish the SDK changes and update `sdkVersion` in [versions.mjs](../player-sdk/versions.mjs) last. Use stable `major.minor.patch` numbers. Increment patch for compatible fixes, minor for compatible additions and major for breaking changes. Add a [new combat revision](../../worker/src/land-combat.js) for incompatible swing timings or damage. Keep earlier revisions and verify the pose limits before releasing.
2. Run `release` once from the frozen checkout. For automatic local staging, run `watch` instead. It runs once immediately, then starts a fresh process when the registry or version file changes. Editing an owner's remote branch never changes an installed game. Use a single writer and preserve the release store between runs.
3. Inspect `status` and the release report. The installer revalidates each source, assembles the land with its selected Three.js runtime and checks its script syntax, isolated frame, travel and room admission. It runs the SDK contracts for each assembled runtime and the offline Worker travel, room, voice and duel checks. These checks run without executing builder code on the host. Play-test the staged games before promoting them.
4. Restart the preview or stage the matching host, files, catalog and room service together. Existing tabs and servers retain the build they loaded. Drain old rooms before switching. Never send a new client to a room that cannot interpret its actions.

```sh
node experiments/land-host/rollout.mjs watch experiments/land-host/breakwater.local.json
node experiments/land-host/rollout.mjs status experiments/land-host/breakwater.local.json
node experiments/land-host/rollout.mjs rollback experiments/land-host/breakwater.local.json breakwater
```

The SDK archive and its checksums live under `untracked/land-rollouts/sdk/<version>`. Reusing a version with different bytes fails. Each mode and channel has its own `current.json` pointing at a complete snapshot. A successful run atomically replaces this pointer after all checks. Keep the store private. Only the snapshot's `play/` and isolated `games/` belong on the corresponding web servers. Serve the latter through the verified [land handler](../player-sdk/land-server.mjs). The account catalog and review data stay outside both public trees.

## Register a land

For [Ooga Chat Go Live](README.md#test-go-live-in-breakwater) grant `stream: true` only when the release declares `gameplayBroadcast`, uses the shared OBL shell, and joins OBL-hosted rooms. Review all surfaces drawn into its public canvas, its effects bus and private transitions on every update. Removing the grant excludes older streaming builds from fallback and rollback. Local test signaling is available only through the separate loopback build command.

Start with [the preview registry](breakwater.local.json). List every managed land explicitly. `local` resolves relative to the registry and is available only in preview mode. A reviewed package uses `reviewId` instead. The id and repository must match. The operator grants `rooms`, `duels`, `voice` and `shell` independently. The owner must also declare support for the corresponding game features. Use `selfHosted: true` without a source for an owner managing their own distribution. They choose when to install the versioned SDK. This does not change an existing self-hosted room endpoint.

For account staging use a separate registry with `mode` set to `accounts`, a channel, and `sites.chamber` and `sites.lands` set to separate approved HTTPS origins. Replace each local path with the full ID from [a reviewed GitHub App import](README.md#what-links-a-repository-to-obl). Simulated reviews and local visitors are refused. Keep the production promotion decision separate.

The [builder's range](../player-sdk/BUILDERS.md#adopt-future-sdk-changes) and any operator `sdk` range must both accept the candidate. Legacy packages accept stable 1.x. SDK 1.2.0 defaults to the three-cut primary on new installs. Existing releases without a recorded combat revision keep classic combat. A builder or operator can pin `primaryCombat`. When both specify a version they must agree. Every supported revision ships in the same SDK release. A compatible pinned land can therefore receive camera and movement updates while keeping its attack. Unknown or conflicting pins fail that land's upgrade. The controller also checks retained builds against the room protocol and available combat rules. Valhodl and DSB use the [native land pipeline](../native-lands/README.md) and do not enter this registry.

## Holds and rollback

A compatible package advances automatically. A failed package keeps its last approved release when its identity, source approval, origins, grants and operator pins still permit it. Otherwise the report marks it blocked and excludes it from the candidate. Removing a registry entry omits it from the next snapshot. A self-hosted entry is informational. An empty managed set, duplicate route or failed shared check stops publication. Never treat a failed staging run as a revocation of an already deployed game.

The one-shot command exits 0 on success, 2 when the snapshot includes a compatibility hold or blocked package, and 1 on a global failure. The report names the owner, reason and active version. Rollback uses the current SDK checkout and restores the selected land's previous verified file, approvals and room settings. Other lands keep their releases. A rerun of the rejected version respects the rollback hold. A higher compatible SDK can advance again. Preserve the previous host and room deployment for a full service rollback.
