# Independent land host

This unofficial pilot keeps a player's URL, sign-in, room connection, consent and return controls on the OBL chamber origin. A separate server delivers one reviewed game file per land hostname. The [builder guide](../player-sdk/BUILDERS.md) describes the four source files and optional assets. [Breakwater](https://github.com/w-s-bitcoin/breakwater) lives in its own repository and uses this same installer.

For automatic rebuilds, per-land compatibility holds and rollback, see [Versioned SDK releases](ROLLOUT.md).

## Island player integration

On this fork the site operator can build the normal Worker pages with the SDK in
the deferred ₿IFRÖST scene. Use a fresh reviewed managed [account release](ROLLOUT.md)
directory containing `catalog.json` and `games/releases.json` with its pinned frames.
Keep this directory outside the public site. For example, to stage local files only, run

```sh
node scripts/site.mjs untracked/island-site --worker-page --headers worker/_headers --land-players=untracked/reviewed-host
```

Use the same private catalog for the island's `LAND_TRAVEL_CATALOG` binding and configure
[each isolated room service](OPERATIONS.md) before enabling account travel. The flag
does not publish a build or change invitations. Leave it off for the invitation pilot.
The staging pilot origin is reserved, and Breakwater's managed example is loopback-only.
Self-hosted room servers continue to use the separate account host.

The chamber loads the shared controls, consent and return UI. A direct `/x/<slug>` link
goes through that same choice. The island checks the exact frame and approved options
with the Worker before opening either a guest or an account visit. A changed policy
closes a stale visit on the next health check. The frame gets no session or microphone.
Joining the room is optional. Nearby voice starts off, duels require consent, and
gameplay streaming requires the reviewed room and shell grants. The island owns
the menus, linked voice and Ooga Chat throughout a shell visit.

Use `--native-lands=valhodl,dsb` alongside this option when rehearsing the separate native
services. Their original URLs, menus and combat stay with their native scenes.

## Two-player room preview

Use a connected package with `"multiplayer": true` in `land.json`. Earlier pinned examples are solo. With the SDK and package built and Deno 2 on PATH, run this from the fork.

```sh
node experiments/land-host/build.mjs --travel --rooms=breakwater --land=../breakwater-build/ooga/connected
```

Open [your local visitor](http://127.0.0.1:8160/x/breakwater) and [Tidewalker](http://127.0.0.1:8160/second/x/breakwater) in separate tabs. In each, check **Join the shared room** and choose **Visit as my Ooga**. The apple and a generated Tidewalker should appear on the pier with different companions. Walk, turn, press **2** for the rifle, **J** for the jetpack and **P** to drive a pet. Look from the other tab after each change. Expand **2 players** to see the roster. Return one visitor to ₿IFRÖST and the other sees **1 player**. A guest or an unchecked box keeps the visit solo. These public test identities work only on loopback. The optional preview uses Deno's built-in WebSocket server and shares the [membership code](../../worker/src/land-room.js) with the Worker.

Each `--rooms=<land-id>` approves one installed release. Managed account builds require [a dedicated service and room binding](OPERATIONS.md) for each installed land, plus the updated private catalog. The deployment configurations leave them disabled. Only the chamber can request a seat. The chamber relays movement and active looks only for the approved release.

To try [duels](../player-sdk/BUILDERS.md#optional-duels), review the open deck in the release's `duelArena` and add `--duels=breakwater` to that command. On the pier choose **Duel**, then **Challenge Tidewalker**. Accept on the second screen. Wait for the countdown and release **V** within reach. Check both health bars. Try **Yield** or walk out of the arena for ten seconds. A room without this flag keeps combat local.

The local preview doubles as a [self-hosted example](../player-sdk/BUILDERS.md#run-your-own-room-server). A builder can run the same game and rooms under their own identities.

### Test nearby voice

With a package that declares [proximity voice](../player-sdk/BUILDERS.md#proximity-voice), add `--voice=breakwater` to either room preview. For an automated check without microphone or speaker access, also add `--voice-test` to the local travel command. The fixture feeds a 500 Hz tone for player one and 750 Hz for Tidewalker through the normal capture stream. It measures the decoded mix before a silent output. Test mode is unavailable in account builds.

Choose **Join voice** in each chamber. Both visitors start listening. Choose **Turn mic on** on each side and check for the other player's frequency. Move more than 12 metres apart, return to the pier, mute one visitor and leave voice. Check that each receiver falls silent at the appropriate step and a new visit starts with voice off. For a manual microphone check omit `--voice-test` and use headphones.

### Keep the OBL menu and voice links

The operator can opt an isolated, OBL-hosted release into the shared controls. Run the following after building Breakwater. Add `--voice-test` for two silent test sources on loopback.

```sh
node experiments/land-host/build.mjs --travel --rooms=breakwater --shell=breakwater --voice=breakwater --duels=breakwater --land=../breakwater-build/ooga/connected
```

1. Open the two local visitor links above. In test mode press **Start linked voice test** in each consent window. Join the shared room and visit as your Ooga. The corner indicator shows the other tab's frequency.
2. Open **Menu** and choose **Contributing Oogas** or **Bananas and top donors**. The normal OBL panels remain in the parent page. Account-only panels still require sign-in. The back arrow returns to ₿IFRÖST.
3. With a panel open, use the headphones button or **Menu → Nearby voice**. Join to listen. Enable each nearby test mic and check the received frequencies. Return one visitor to ₿IFRÖST. The open panel should remain in place. The nearby receiver should fall silent while the linked indicators continue. Tap a test indicator to disconnect it.

The [shell](shell.js) leaves OBL's own voice connection running and changes the presence zone to `none` until return. That removes chamber proximity while the Room continues enforcing mutual links, mute and revocation. Nearby audio uses the separate land room, starts off and closes on departure. Turning on the OBL mic or entering Ooga Chat cancels nearby capture. Speaking nearby again requires a new click. The frame never gets either audio stream, microphone permission, link list or OBL credentials.

In local test mode a [synthetic link](link-fixture.js) uses a same-origin browser channel to exercise audio continuity across navigation. The nearby test uses the actual local room relay. Verify signed-in linked speech and revocation on staging before rollout. Standard external visits and self-hosted room servers retain the modal visit and disconnect island voice. See [native lands](../native-lands/README.md) for the existing-URL version of this design.

## Test Go Live in Breakwater

Rebuild OBL and the local [Breakwater package](../player-sdk/BUILDERS.md#ooga-chat-go-live) first. In the SDK checkout run

```sh
node experiments/land-host/build.mjs --travel --rooms=breakwater --shell=breakwater --stream=breakwater --live-test --voice=breakwater --voice-test --duels=breakwater --land=untracked/breakwater/shell-build/ooga/connected --port=8234
```

1. Open [the host](http://127.0.0.1:8234/x/breakwater) and [Tidewalker](http://127.0.0.1:8234/second/x/breakwater) in two visible windows of one browser profile. On each, check **Join the shared room** and visit as your Ooga.
2. From the first player's Menu open Ooga Chat. Choose **Start a chat → Go Live → Start**. Keep the host visible. On the other side open Ooga Chat, join the listed chat as a listener and press **Watch gameplay**. The picture excludes the host's menus. Walk up to the bell and ring it.
3. Mute game sound, then unmute it. Return the host to ₿IFRÖST. Gameplay pauses and the viewer stays in Ooga Chat. **Stop** ends gameplay and leaves voice available.

Run `node experiments/land-host/live-check.mjs 8234` against the same server with no other fixture windows open to exercise the flow in disposable Chrome. The local adapter uses synthetic chat accounts and voice, a same-origin browser channel for signaling and two real WebRTC connections for gameplay. It never contacts a live media service. The account build omits this adapter. Use the registry's `stream` grant or `--stream=<id>` only for reviewed public game feeds. Confirm live SFU playback and moderation separately in authorized staging.

## Verified self-hosted preview

With a current connected package, Node 22 with built-in SQLite and Deno 2, run this from the SDK checkout.

```sh
node experiments/land-host/build.mjs --travel --rooms=breakwater --duels=breakwater --self-host=breakwater --port=8176 --land=../breakwater-build/ooga/connected
```

Open [the apple](http://127.0.0.1:8176/x/breakwater) and [Tidewalker](http://127.0.0.1:8176/second/x/breakwater). Check the room address on each consent screen. Choose **Join the shared room** and **Visit as my Ooga**. Challenge the other visitor on the pier. Check that the duel and both health bars survive a minute. Return one visitor and try **Play as guest**. The other visitor should be alone.

The [chamber preview](verified-preview.mjs) uses simulated GitHub responses, two test sessions, the OBL Worker routes and an in-memory database with the OBL migrations. The second URL selects the second fixture. Keep it on loopback. The game listens on the next port. An [independent Deno process](operator-preview.mjs) listens two ports above the chamber with only public release configuration and an ephemeral public key. Restarting discards the keys, accounts and room.

For an approved HTTPS account build, specify `--rooms=breakwater --self-host=breakwater@wss://rooms.example.org/room/breakwater` alongside `--accounts` and your release. Use an isolated, cookie-free server on a dedicated operator domain. The installer pins the exact socket in the chamber's policy and catalog. The land package cannot provide the URL. Configure the OBL Worker secret `LAND_ROOM_SIGNING_JWK` with a dedicated private ECDSA P-256 JWK encoded as JSON. Give the operator only its public JWK, the trusted issuer origin and that release's catalog row. Keep the signing key separate from `LAND_TRAVEL_KEY`. A verified external room needs no `LAND_ROOMS` binding.

See the [server adapter](../player-sdk/BUILDERS.md#welcome-verified-obl-players) and [isolation plan](ISOLATION.md). Live onboarding, key rotation, quotas and incident response require separate operational review.

## Play the example

In a room-enabled Breakwater build, release a swing beside the bell. The second visitor should hear it and see who rang it. Open the roster to check the lighthouse and windmill. Activate one on each island, then leave and rejoin while the other tab stays connected. The two switches should still be on. No previous bell strike should replay. Leave both tabs and join again to check the fresh room. The [interaction guide](../player-sdk/BUILDERS.md#shared-interactions) covers the two delivery modes.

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

## Onboard a builder with OBL Lands

For the complete invitation, review, subscription and withdrawal flow, use the [onboarding guide](ONBOARDING.md). The commands below inspect an installation and stage a preview. They do not approve a hosted release.

The operator can import a published GitHub release on demand. The [builder](../player-sdk/BUILDERS.md#publish-a-pilot-package) supplies the package. Only the operator needs the App credentials. A local folder preview still works without GitHub.

1. [Register a separate GitHub App](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/registering-a-github-app) named **OBL Lands** for the pilot owner. Choose **Only on this account** for Breakwater. Grant repository **Contents → Read-only** and the required read access to metadata. Leave every other permission off. Disable webhooks and user authorization. This pilot checks for releases when the operator runs the command. Supporting installers outside the pilot account requires a separate decision about public availability.
2. Install on **Only select repositories** and choose **w-s-bitcoin/breakwater**. Keep the Ooga editor App separate. Store the Lands App private key outside both checkouts and any web root, in a private directory with owner-only file access. Never send it to a builder, the browser or the game server.
3. Take the expected numeric GitHub owner ID from the builder's authenticated account. For this pilot the operator checks it manually. Run the commands below from the fork, substituting the GitHub App ID and local file path. Set `OBL_LANDS_APP_SLUG` if GitHub assigned a slug other than `obl-lands`.

```sh
export OBL_LANDS_APP_ID='<app-id>'
export OBL_LANDS_KEY_FILE="$HOME/.config/obl-lands/obl-lands.pem"
node experiments/land-host/lands-app.mjs w-s-bitcoin/breakwater 95375789
node experiments/land-host/lands-app.mjs w-s-bitcoin/breakwater 95375789 v0.1.0-pilot.1 1517270671
```

The first command checks the App, personal installation and active public repository and lists recent published tags. Confirm the repository ID against the builder's record (Breakwater is `1517270671`). The second command stages the named release for review. The [importer](lands-app.mjs) asks for a read token scoped to that repository, checks the tag's commit against the package declaration, checks GitHub's asset digest and validates each file. It never runs the builder's build. Compare the submitted code and assets with the source at that commit. A matching declaration alone does not prove how a package was built.

### Review a release

Inspect `untracked/land-reviews/<review-id>/review.json` and the accompanying package outside both web roots. Confirm the owner and repository IDs, land ID and unused or already assigned slug before loading it. A transfer, replacement repository, changed asset or new tag needs fresh review. To preview approved bytes with a local character, copy the complete review ID into the following command.

```sh
node experiments/land-host/build.mjs --travel --port=8166 --reviewed='<review-id>'
```

Open [Breakwater](http://127.0.0.1:8166/x/breakwater), approve entry, check the controls and return to ₿IFRÖST. The [review loader](review.mjs) rechecks both files before assembly. A reviewed build uses `untracked/breakwater/reviewed/isolated/`. Simulated review records work only with local travel. Run `node --test experiments/land-host/onboarding.test.mjs` for the offline GitHub contract.

No GitHub event changes the running catalog. To roll back a local preview, restart with a previous approved review ID. Uninstalling the App prevents future imports and hosted renewals once GitHub removes access. Local copies remain. For immediate hosted withdrawal use the [private operator procedure](ONBOARDING.md#withdraw-a-release).

## Test account travel

The [OBL Worker path](../../docs/auth-and-presence.md#independent-land-visits-on-the-personal-fork) uses the site's existing sign-in and authorization routes. From the fork, after the steps above, run

```sh
npm run build:worker-data
node experiments/land-host/build.mjs --accounts --land=../breakwater-build/ooga/connected --source=breakwater@b9ee8a5b28b74916936288d700149102be6a8b25
node --test worker/test/land-travel.test.mjs
node experiments/land-host/contract.mjs
```

The Worker test uses an in-memory database with the OBL migrations and simulated GitHub responses. The account build rejects local character and profile overrides. It writes three outputs under `untracked/breakwater/isolated/accounts/`.

| Output | Operator |
| --- | --- |
| `play/` | Trusted chamber on `http://127.0.0.1:8164` with the test OBL Worker's same-origin `/auth/` and `/api/` routes. Apply its `_headers`. |
| `games/` | Separate release directory with a private `releases.json` allowlist. Run `node experiments/player-sdk/land-server.mjs untracked/breakwater/isolated/accounts/games` for the loopback game listener on port 8165. Only the approved HTML is served. |
| `catalog.json` | Candidate Worker binding. Keep this file out of both web roots. Check the exact release, domain and repository before enabling it. |

Use a clean host root. Never serve the parent directory. The Worker requires the OBL sign-in configuration, `SITE_ORIGIN`, migrated `DB` including `0058_land_travel.sql`, `LAND_TRAVEL_CATALOG` as an object, a `LAND_TRAVEL_LIMITER` rate limiter and a separate stable secret `LAND_TRAVEL_KEY` (32 random bytes encoded as base64url). Enable with `LAND_TRAVEL="1"` only on the configured test host.

For an operator-run HTTPS test, set `OBL_CHAMBER_ORIGIN` and `OBL_LANDS_ORIGIN` to exact origins without paths. Use a dedicated game domain outside the OBL cookie domain. Serve each managed subdomain through its own [package Worker](OPERATIONS.md). The static game listener above is for loopback and does not enforce the managed service's limits or withdrawals.

Before enabling a live route, rehearse package distribution, private controls, provider limits, outages and recovery in staging. This build leaves every deployed environment unchanged.
