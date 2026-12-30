# Source ownership and hosting for Valhodl, Ember Den and DSB Land

Local pilot in the personal fork. No live route, database, account or deployment changes.

## Valhodl and DSB Land stay on OBL infrastructure

[Rules Without Rulers](https://github.com/rules-without-rulers) will maintain Valhodl and [Yellow](https://github.com/YellowBrokeIt) will maintain DSB Land. Each gets a personal source repository. The repository names and numeric IDs are pending. OBL continues to build, serve and operate both lands, including multiplayer, voice, moderation and saves. Ember Den is deferred.

Extract each land's native scenes, assets, rules and tests with their history and credits. Keep the current renderer, browser origin, URLs, player identities and storage. The repository move requires no save migration or external room handoff.

| Land | Maintained in the land repository | Operated by OBL |
| --- | --- | --- |
| Valhodl | Yard and Keep scenes, layouts, ship and enemy rules, ShipWars and progression rules | The existing [Keep simulation](../../worker/src/games/keep.js) at `keep:keep:v1`, [progress saves](../../worker/src/keep-progress.js) and media storage |
| DSB Land | Exterior, interiors, props, Studio presentation, media catalogue and rescue gameplay | [Studio permissions and playback](../../docs/dsb-studio-session.md), media, [radio timing](../../worker/src/dsb-timing.js), shared items and the existing [rescue service](../../worker/src/games/dsb-rescue.js) where enabled |

Keep the OBL Worker entry points, authentication, deployment configuration, database migrations and credentials under OBL control. The Keep server imports several modules also used by the client. [Studio policy](../../worker/src/studio-policy.js) imports the same catalogue as the page. Build both sides from the same approved land revision. Review changes to those files as backend changes.

## How a native land update ships in the pilot

The [native release guide](../native-lands/README.md) covers source exports, verified imports, OBL review, separate Worker builds, rollback and the storage handoff. Each owner publishes a tagged candidate. The importer checks the sources against the tag and prepares a local change for OBL review. Only OBL deploys. Shared contracts still require a coordinated release.

The regular site and production workflow keep their current behavior. The local pilot can serve each native scene and host its game independently. Changing a Durable Object namespace requires a separate, rehearsed state transfer. Neither publishing a tag nor deploying assets changes the active game storage.

## Where the Breakwater pilot stops

The pilot gives each release a reviewed artifact, an isolated frame, a host-controlled return button and a room scoped to the installed release. The SDK draws public looks and poses. The game never receives the OBL session or a room ticket. The [room tests](../../worker/test/land-travel.test.mjs) cover a failed room upgrade alongside account lookup and travel to another land.

The OBL-hosted variant packages game files together, serves their hostnames from one process, and uses the same Worker, room binding and account database for room admission and revocation. An exception on one upgrade can return 503 locally. A shared deployment failure, exhausted account quota or provider suspension could affect all of them. An iframe also shares the visitor's device resources. Do not use the pilot as the production isolation boundary.

Builders can also [host the full game and room service](../player-sdk/BUILDERS.md#run-your-own-room-server) under their own identities. The optional [verified room preview](README.md#verified-self-hosted-preview) separates room traffic from account traffic. A standalone process admits players using a pinned OBL public key. The chamber requests a short-lived signed identity at entry and renewal. Neither movement nor combat goes through OBL's account service. The local servers still share a machine.

## What to share

- **OBL** owns sign-in, publication validation and moderation, the directory, an allowlist of approved releases, per-land admission and a working return path. The island loads without contacting a land, including at startup and when opening the directory. Serve a cached listing if an operator is offline. Keep external game code out of the OBL page and Worker. Native Valhodl and DSB Land releases receive the same review as other OBL code.
- **The SDK** is a versioned dependency pinned by each land. Share the Ooga rig, active public look, controls, camera preferences, attachment points, remote presentation and message schemas. Each land declares compatible versions and capabilities. Run compatibility tests on the previous and proposed releases before changing a pin.
- **The hosting operator** owns CI credentials, deployment, asset origin, backend, rooms, storage, secrets, recovery procedures, moderation, limits and bill. OBL operates both Valhodl and DSB Land. Use separate service accounts with independent quotas and a dedicated hosting account and registrable domain for Ember Den. Do not share a wildcard deployment token, database binding, media key or payment service. Budget for provider-wide failures even with separate accounts.
- **Entry and exit** stay under the player's control. Valhodl and DSB Land keep their existing OBL addresses, including `/valhodl`, `/valhodl-keep`, `/dsb`, `/dsb-studio` and the other DSB interiors. Reserve `/x/<slug>` for external listings such as Breakwater. Resolve the approved release behind each route. A disabled destination shows an unavailable notice and an immediate way back. Consider a separate top-level visit for the Den if the player device also needs isolation. Keep the parent return control in framed visits and an OBL-owned return URL in top-level visits.

## Keeping OBL open in Valhodl and DSB Land

Keep both lands on native scene transitions within one OBL page. OBL owns navigation, focus, menus, panels and the microphone. Try [Breakwater with the OBL menu](README.md#keep-the-obl-menu-and-voice-links) to exercise the same ownership across an isolated viewport. The native scenes use their existing zones and the site voice coordinator. Only a framed visit needs the temporary link-only zone.

Keep open panels, scroll positions, selections and drafts where they still apply. Update the map, local roster and available actions in place after confirmed arrival. Release the old scene's controls and permissions. A panel with focus takes keyboard and touch input before the game. Keep the return action available even if the land stops responding.

Use OBL's [cross-room voice work](../../docs/voice-coordinator.md) as the starting point. Keep mutual links, mute and listen-only choices with OBL. Carry eligible linked conversations across a verified transfer. Drop old proximity audio on departure and authorize new nearby speakers against the destination's membership and zone rules. A link grants no right to speak in [DSB Studio](../../docs/dsb-studio-session.md). Pause affected audio if consent or membership cannot be confirmed. Never start a second microphone in the land.

Before cutover, link two players and leave one in ₿IFRÖST. Have the other cross into each land with Online Oogas open. Verify the link, mute, unlink, panel position and local map. Check that nearby bystanders lose audio, a Studio listener cannot publish and a failed land still leaves OBL controls usable. Repeat on desktop and phone.

## What to change before moving a land to separate hosting

These steps apply when the hosting operator changes. Both native repository moves can proceed independently of this work.

1. Provision a separate service per operator. Review the room address and release, distribute the verification key independently, rehearse key rotation and test withdrawal and revocation. The pilot relies on lease expiry for a disconnected authority. A venue needing immediate revocation also needs an active revocation channel. Keep session hashes, global player IDs and database access inside OBL.
2. Keep high-frequency movement, local simulation and assets on the land's own infrastructure. Budget OBL voice separately for each integrated land. Rate-limit grants and public look refreshes by land as well as by visitor. Cache approved assets by digest. Enforce room capacity, connection, bandwidth, CPU and voice budgets independently. Bound queues, timeouts and retries. Stop new admissions for one land when it reaches its limit. Neither an overloaded room nor its retries may consume the island's reserved capacity.
3. Separate transient presence from durable game state. Use one authority per match or saved world. An SDK pose is a drawing instruction. The land server decides eligibility, collisions, hits, rewards and persistence. Never accept writes to OBL inventory, balances or progression from a land. Release venue-specific voice permissions on transfer. An existing OBL conversation can continue where permitted. An independently operated voice service always requires separate consent.
4. Add independent controls to pause admissions, revoke a release, drain healthy sessions and roll back one destination. Distinguish a failed join from losing a live game. If the game has unresolved state, pause it safely and allow the visitor to leave. Never substitute a local session that can award a second outcome. Pin reconnects to the existing match authority during a deploy.

## Migration sequence

Use the [destination ownership inventory](../../docs/destination-ownership.md) to preserve existing crossings and access checks. A separate Room can help divide work within the same hosting service.

| Stage | Move together | Prove before cutover |
| --- | --- | --- |
| Breakwater | Static release and room on independent services | Two players see each other. Kill the land server, then the room. Check the island, another destination, return, reconnect and an isolated rollback. |
| Valhodl | Move source maintenance to Rules Without Rulers. OBL keeps hosting, the existing world and saves. | Rehearse a release and rollback with an existing save, ship and ShipWars session. Preserve area offsets, level, loadout and portal return. |
| DSB Land | Move source maintenance to Yellow. OBL keeps hosting, Studio, radio timing and rescue services. | Rehearse a release and rollback with the same OBL services. Verify direct links, outdoor and indoor transitions, host and listener permissions, one [Studio timeline](../../docs/dsb-studio-session.md) and saved rescue progress where enabled. |
| Ember Den | Public floor, aquarium, lifts, High Rollers access, suites, tables, spectators, game storage and any economy | Test private entry, reconnect to a live hand, one outcome per hand, denied access, interrupted lifts, a shutdown during play and table recovery. Confirm OBL remains usable with every Den endpoint unavailable. |

Start the Den's operational and legal review before any public pilot. Document the actual operator, what players stake or receive, distribution, age and location controls, terms, moderation and who handles complaints. Have counsel assess whether OBL should list, authenticate, link to or integrate the service at all. Treat hosting separation and legal responsibility as separate decisions.

## Release gate for separate hosting

Take Ember Den's entire deployment offline. An island visitor should still be able to sign in, walk, speak, enter Valhodl or DSB Land and return to ₿IFRÖST. A visitor already in the Den can return without a reply from it. The Den can recover its own tables without rolling OBL back.

Exercise the outage criterion on staging with independent accounts, network failures, exhausted land budgets, a bad release and a revoked grant. Verify no unauthorized cross-land poses, media, credentials, table state or writes. Check existing links, Back, reload, desktop and phone. Rehearse a per-land restore and reconcile in-flight games before retiring the old deployment. Record which failures still share a dependency and who can stop the release.
