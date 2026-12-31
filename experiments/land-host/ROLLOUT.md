# Versioned SDK releases

Use this pilot to stage one reviewed SDK across a registry of independent lands. It runs on an operator machine. It never publishes a GitHub release, edits a builder repo, deploys a Worker or replaces a running room.

## One multiplayer implementation, independent releases

The [local backend pilot](OPERATIONS.md#distributed-movement-in-breakwater) builds the island and managed services from the same [directory](../../worker/src/movement-directory.js), [membership book](../../worker/src/movement-book.js), [placement policy](../../worker/src/partition-policy.js) and [movement owner](../../worker/src/movement-owner.js). Fix handoffs, fencing, lease recovery and partition placement there once. Each deployment owns separate storage and live connections. There is no runtime call to the main island's directory. Island terrain, transport, accounts and combat stay with their adapters. The [land adapter](../../worker/src/land-movement.js) translates the existing SDK packets, including its wider coordinate range. A new movement backend does not select a new combat profile.

The [backend operator](../land-ops/BACKEND.md) rehearses this plan on local Workers with separate version numbers, the packaged starter, a Breakwater pilot and an independent hold and rollback for each land. Its staging plan compiles private Workers for review. Provider measurements, deployment approval and public traffic remain separate work. The Web SDK installer below only handles client releases.

1. Classify each main-land change at review. Put shared fixes in the platform. Keep scene rules in the scene adapter. If a change is useful to several games, add a tested capability with a default that preserves existing behavior. Never maintain a copied SDK implementation. While the work lives on a fork, merge rock into the fork and check changes to those shared files and their callers before preparing a candidate.
2. Build the island and all affected adapters from one reviewed source revision. Record the source revision, Worker bundle digest, storage migration, protocol family and compatible client versions for each deployment. The generated receipt's `platform` is a protocol choice. Two builds of the same protocol can have different code. Pin the exact Worker artifact independently of the HTML digest, client SDK and combat version.
3. Gate shared changes on island contracts and the Breakwater rehearsal. Run both supported protocols through admission, handoff where supported, reconnect, shutdown and rollback. Require old and new readers to coexist before changing a storage schema. Introduce incompatible behavior under a new protocol and keep the previous one available while its connections drain.
4. After staging approval, try a compatible patch on Breakwater first. Check owner load, handoff errors, disconnects, delay, dropped traffic and spend against the previous release. Then promote in small batches with a hold and rollback per land. A routine server fix should need no builder action. Self-hosted operators install their own updates. For an unsafe version, stop new admissions and withdraw or patch it through the operator controls.
5. Roll back the affected service to its last compatible bundle with its own namespaces intact. Drain first if socket attachments differ. Keep prior migrations and restore a verified checkpoint before reopening if the old reader cannot read the current data. Never let both versions write the same world independently.

Valhodl and DSB Land keep their current game services, routes, UI, physics and state until each has an adapter and has passed parity, migration and recovery checks. Their release schedules and failures remain independent.

### Compatibility for the elastic pilot

The island and managed lands share [distance ranking](../../worker/src/motion-rank.js). Keep the rate policy and the packet format with each adapter. The managed Worker announces `poses: 1` on its roster. A matching account chamber opts in once per connection. Either side can roll back independently. A chamber that sees no offer stays on single poses, and the Worker continues to send single poses to any chamber that has not opted in. A batch can still follow a single-pose join snapshot. The builder receives its existing individual peer events through the chamber.

The [elastic scaling profile](OPERATIONS.md#automatic-scaling-per-land) adds socket homes to the two movement namespaces. Keep the new migrations when preparing a rollback. The managed service receipt records the profile and the operator's seat ceiling. Build a matching chamber and voice worklet. Only a chamber that advertises `roster.32` alongside the existing grant can enter this profile. Core verifies the existing grant and forwards the understood roster capability through its private upgrade. The capability never grants a seat or selects a server.

For a future rollout, deploy the backward-compatible Core parser first, then the chamber with the matching worklet. Drain direct sockets before changing a land's profile. Confirm that the game's remote character rendering and its own gameplay accept the new roster size. For rollback, drain the enlarged roster before routing back to the previous eight-seat Worker. A new Worker clamps saved operating limits to its technical ceilings. No changes to the builder repository, package digest or combat profile are implicit in a capacity change.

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

For account staging set `mode` to `accounts`, `stage` to `staging` and `sites.chamber` and `sites.lands` to separate approved HTTPS origins. Use a distinct channel per environment. Account builds require [desk approval](ONBOARDING.md#invite-and-review) in that environment. Use a full review ID to pin one approval, or follow approved updates with a row like this one.

```json
{"id":"sunspire","repository":"builder/sunspire","reviewId":"approved"}
```

The desk supplies all grants. Any flags you include must match. A pending update leaves the previous approval in place. The latest submission with a decision to approve or revoke controls the selection. Revoking that release stops staging until a new approval or an explicit approved pin. Production uses a separate decision in the `production` stage. Rehearse the same path in `preview` mode with `stage` set to `local` for simulated reviews.

The release watcher also observes the selected stage's ledger. Run it separately from the read-only tag scanner. It verifies the registry and ledger again before replacing the snapshot. Restart the watcher if you change the environment. When following approved updates, rollback can use an earlier package that still has approval and matching grants. A fixed review ID permits only that release. It stays on hold for that SDK and target review until either changes. Staging never revokes a live session or deploys a service.

The [builder's range](../player-sdk/BUILDERS.md#adopt-future-sdk-changes) and any operator `sdk` range must both accept the candidate. Legacy packages accept stable 1.x. SDK 1.2.0 defaults to the three-cut primary on new installs. Existing releases without a recorded combat revision keep classic combat. A builder or operator can pin `primaryCombat`. When both specify a version they must agree. Every supported revision ships in the same SDK release. A compatible pinned land can therefore receive camera and movement updates while keeping its attack. Unknown or conflicting pins fail that land's upgrade. The controller also checks retained builds against the room protocol and available combat rules. Valhodl and DSB use the [native land pipeline](../native-lands/README.md) and do not enter this registry.

## Three.js maintenance

The [SDK pin](../player-sdk/versions.mjs) fixes one exact version and SHA-512 digest. Each build verifies the archive before reading it. The game never queries npm or GitHub. HTTPS account builds, account rollouts and the staging and production service packaging command check the pinned npm metadata and GitHub's reviewed advisories and malware notices. A changed digest, deprecation, affected version or unavailable check stops that operation. Cached local previews work offline.

Schedule `node experiments/player-sdk/three-maintenance.mjs --prepare` daily on the operator machine. It also checks npm's latest stable release and, when clear, writes a proposed version and digest change under `untracked/three-updates/`. A current advisory still requires action even if a patch is ready. Review the release notes, the archive and SDK version bump. Run the pin checks, all combat contracts and a Breakwater preview with water and lighting before promoting. Rebuild any bundled addons from the same archive.

An old or missing renderer pin disqualifies a retained release from fallback and rollback. Rebuild those packages with the current pin. For an affected deployed build, use the existing emergency controls as needed, then stage and deploy the verified replacement. Notify self-hosted owners to rebuild. A clean check covers published notices only.

## Holds and rollback

A compatible package advances automatically. A failed package keeps its last approved release when its identity, source approval, origins, grants and operator pins still permit it. Otherwise the report marks it blocked and excludes it from the candidate. Removing a registry entry omits it from the next snapshot. A self-hosted entry is informational. An empty managed set, duplicate route or failed shared check stops publication. Never treat a failed staging run as a revocation of an already deployed game.

The one-shot command exits 0 on success, 2 when the snapshot includes a compatibility hold or blocked package, and 1 on a global failure. The report names the owner, reason and active version. Rollback uses the current SDK checkout and restores the selected land's previous verified file, approvals and room settings. Other lands keep their releases. A rerun of the rejected version respects the rollback hold. A higher compatible SDK can advance again. Preserve the previous host and room deployment for a full service rollback.
