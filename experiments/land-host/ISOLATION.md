# Hosting Valhodl, Ember Den and DSB Land independently

Proposed migration for the personal fork. No live route, database, account or deployment changes.

**Acceptance criterion.** Take Ember Den's entire deployment offline. An island visitor can still sign in, walk, speak, enter Valhodl or DSB Land and return to ₿IFRÖST. A visitor already in the Den can return without a reply from it. The Den can recover its own tables without rolling OBL back.

## Where the Breakwater pilot stops

The pilot gives each release a reviewed artifact, an isolated frame, a host-controlled return button and a room scoped to the installed release. The SDK draws public looks and poses. The game never receives the OBL session or a room ticket. The [room tests](../../worker/test/land-travel.test.mjs) cover a failed room upgrade alongside account lookup and travel to another land.

The pilot still packages game files together, serves their hostnames from one process, and uses the same Worker, room binding and account database for room admission and revocation. An exception on one upgrade can return 503 locally. A shared deployment failure, exhausted account quota or provider suspension could affect all of them. An iframe also shares the visitor's device resources. Do not use the pilot as the production isolation boundary.

Builders can also [host the full game and room service](../player-sdk/BUILDERS.md#run-your-own-room-server) under their own identities. The loopback example uses the portable SDK room adapter for membership, remote Oogas, shared scenery and optional duels. Operators can use their own account service and pay their infrastructure provider directly. Linking those deployments to a verified OBL identity still needs the scoped grant and revocation work below.

## What to share

- **OBL** owns sign-in, publication validation and moderation, the directory, an allowlist of approved releases, per-land admission and a working return path. The island loads without contacting a land, including at startup and when opening the directory. Serve a cached listing if an operator is offline. Never import a land's code into the OBL page or Worker.
- **The SDK** is a versioned dependency pinned by each land. Share the Ooga rig, active public look, controls, camera preferences, attachment points, remote presentation and message schemas. Each land declares compatible versions and capabilities. Run compatibility tests on the previous and proposed releases before changing a pin.
- **Each operator** owns its own repository, CI credentials, deployment, asset origin, backend, rooms, storage, secrets, recovery procedures, moderators, limits and bill. Use separate service accounts with independent quotas and a dedicated hosting account and registrable domain for Ember Den. Do not share a wildcard deployment token, database binding, media key or payment service. Budget for provider-wide failures even with separate accounts.
- **Entry and exit** stay under the player's control. Preserve existing destination links through OBL-owned aliases and give each release a canonical `/x/<slug>` route. A disabled destination shows an unavailable notice and an immediate way back. Consider a separate top-level visit for the Den if the player device also needs isolation. Keep the parent return control in framed visits and an OBL-owned return URL in top-level visits.

## What to change before migration

1. Replace the shared room backend with a per-land service. OBL's trusted chamber should connect directly to that approved service after consent. Use short-lived, single-use grants scoped to the audience, operator, release, room, subject, permissions and appearance revision. Require a new grant on reconnect or transfer. Never forward the pilot's internal session hash, global player ID or database access to an operator. Support expiry and revocation without querying the OBL session database for each room heartbeat. Keep the browser's land code behind the existing narrow message channel.
2. Keep high-frequency movement, local simulation, voice and assets on the land's own infrastructure. Rate-limit grants and public look refreshes by land as well as by visitor. Cache approved assets by digest. Enforce room capacity, connection, bandwidth, CPU and voice budgets independently. Bound queues, timeouts and retries. Stop new admissions for one land when it reaches its limit. Neither an overloaded room nor its retries may consume the island's reserved capacity.
3. Separate transient presence from durable game state. Use one authority per match or saved world. An SDK pose is a drawing instruction. The land server decides eligibility, collisions, hits, rewards and persistence. Never accept writes to OBL inventory, balances or progression from a land. Keep voice consent and moderation scoped to a venue. Release the old voice grant on transfer and never reconnect the microphone automatically.
4. Add independent controls to pause admissions, revoke a release, drain healthy sessions and roll back one destination. Distinguish a failed join from losing a live game. If the game has unresolved state, pause it safely and allow the visitor to leave. Never substitute a local session that can award a second outcome. Pin reconnects to the existing match authority during a deploy.

## Migration sequence

Use the [destination ownership inventory](../../docs/destination-ownership.md) to preserve existing crossings and access checks. An existing Room split is a useful migration boundary. It still needs a separate deployment.

| Stage | Move together | Prove before cutover |
| --- | --- | --- |
| Breakwater | Static release and room on independent services | Two players see each other. Kill the land server, then the room. Check the island, another destination, return, reconnect and an isolated rollback. |
| Valhodl | Yard, Keep, ships, enemies, ShipWars, media and progression. Preserve the [Keep simulation](../../worker/src/games/keep.js) across both scenes. | Cross the portal both ways, preserving area offsets, level, loadout and return. Recover a ship and a match after restart. Keep one writer for the saved world. |
| DSB Land | Exterior and interiors, timing, Studio program, moderation, media, rescue and separate voice scopes | Verify direct links, outdoor and indoor transitions, host and listener permissions, one [Studio timeline](../../docs/dsb-studio-session.md), and independent rescue sessions. |
| Ember Den | Public floor, aquarium, lifts, High Rollers access, suites, tables, spectators, game storage and any economy | Test private entry, reconnect to a live hand, one outcome per hand, denied access, interrupted lifts, a shutdown during play and table recovery. Confirm OBL remains usable with every Den endpoint unavailable. |

Start the Den's operational and legal review before any public pilot. Document the actual operator, what players stake or receive, distribution, age and location controls, terms, moderation and who handles complaints. Have counsel assess whether OBL should list, authenticate, link to or integrate the service at all. Treat hosting separation and legal responsibility as separate decisions.

## Release gate

Exercise the outage criterion on staging with independent accounts, network failures, exhausted land budgets, a bad release and a revoked grant. Verify no cross-land poses, media, credentials, table state or writes. Check old links, Back, reload, desktop and phone. Rehearse a per-land restore and reconcile in-flight games before removing the original route. Record which failures still share a dependency and who can stop the release.
