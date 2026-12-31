# Connect a Three.js land to ₿IFRÖST

This unofficial pilot runs on the [personal fork](https://github.com/w-s-bitcoin/oogaboogaland/tree/codex/three-land). [Breakwater](https://github.com/w-s-bitcoin/breakwater) is a separate example repository. You can test your own land without changing OBL source or publishing anything.

## Create a playable land

Use Node 22 or later with npm. Get the starter archive and its SHA-256 checksum from the pilot maintainer. Check the digest against a trusted copy before running it. From the folder containing the archive, run

```sh
npx --offline --yes ./create-obl-land-1.6.0.tgz sunspire
```

Open the printed local URL. You should see a Guest Ooga on a floating island. Press **Enter** or choose **Walk to beacon**, then **Light beacon**. Change `beaconColor` in `sunspire/ooga/connected/game.js`, save and refresh. The archive includes the SDK, the pinned Three.js runtime and the local preview. No OBL checkout, account or internet connection is needed to play.

The command creates a separate folder beside the archive when run as shown. Run it again to reopen your land without overwriting edits. You can pass a folder path instead, including an empty directory or an existing land with an `ooga/connected/` package. Use a lower-case name like `misty-cove` for new folders. Ctrl+C stops both local servers. Each preview finds two free consecutive loopback ports. Append `--port=8180` to choose a fixed pair.

The generated [game](../land-host/starter/game.js) gives you a scene, terrain limits, a beacon interaction and the SDK camera and controls. Keep the four files in `ooga/connected/`. Replace `your-handle` in `land.json` with your repository owner before sharing. To try your own character and the full chamber flow, use the [local installer](#try-the-listing-locally) with `--land=/path/to/sunspire/ooga/connected`.

Already working in the SDK checkout? Run `npm run land -- sunspire` there to create a sibling folder beside the checkout. This builds the runtime from source and needs tar and access to npm on first use. For the checkout's `--multiplayer` mode, run `npm run build:worker-data` once to prepare the Worker modules. The standalone archive already includes an empty fixture catalog.

You own the scenery, puzzles, NPCs and local game rules. The SDK supplies visitor movement, camera, controls and appearance. For shared outcomes such as who wins a race, use a supported server rule or run your own room service. A connected game cannot install arbitrary code in the OBL backend.

## Try two local players

With Node 22.13+ and Deno 2 on your PATH, start a fresh project or reopen an existing one.

```sh
npx --offline --yes ./create-obl-land-1.6.0.tgz sunspire --multiplayer
```

Open the two printed player links in separate tabs of the same browser. Choose **Join shared room** in each. Move one Ooga and watch the other tab. Light the beacon, then flash it. The room remembers the light for late arrivals and relays each flash once. Refresh either tab and rejoin while the other stays. The beacon resets once everyone leaves. **Visit solo** uses the test Ooga without a room. **Play as Guest** skips account travel.

The launcher creates two temporary accounts in memory. The host uses the OBL travel handler to exchange a one-time grant. The separate WebSocket room verifies a signed proof for each connection and asks for renewals. Only the host handles session cookies and proofs. The game receives `arrival.mode === "local"` and public SDK updates. Anyone on this machine can open the test links. Keep this fixture on loopback. It never signs in to GitHub or connects to live OBL.

New projects created with the flag declare `"multiplayer": true` in `land.json`. For an existing project with no declaration the flag enables a local trial only. Explicit `false` disables it. File edits that change the installed release start a fresh room. Refresh both tabs to rejoin. Hosted rooms still require operator approval.

### Try proximity voice and duels

```sh
npx --offline --yes ./create-obl-land-1.6.0.tgz pine-crest --voice-test --duels
```

Each feature enables multiplayer. Repeat the flags when reopening. On creation the launcher adds the selected features to `land.json`. Existing projects keep their files and must declare [voice](#proximity-voice) or a `duelArena` before enabling them. Launching with `--multiplayer` alone keeps both off.

Join voice in both tabs and turn on the two test senders. Each should receive the opposite tone within 12 metres and fall silent outside that distance. Audio output and microphone access are disabled in this test. Use `--voice` for real audio. Joining is listen-only until the player enables their mic.

Select the other Ooga or their name at spawn. The host provides a local profile, volume, mute and a **Duel** invitation. The example calls `visit.room.select(id)` with a public roster ID to request the menu. Only the host can send a challenge or accept one. The example uses `duelChanged` to show the approved arena and equip weapons while the match is active. Try **V** for primary swings, **1** and **2** to switch weapons and **Yield** to return to the beacon. The room determines health and results.

## Start with an existing game

Keep the original site and give the connected build its own entry or build flag. Start from your scene source. The examples below use a fictional bell tower. Replace its details with your own.

1. Build the scene, renderer, camera, scenery and NPCs. Keep terrain queries, pathfinding, quests and dialogue in the game.
2. In connected mode, skip the original input listeners, playable character, follow camera and any code that moves the player independently. Make traffic and interactions read the visitor's position. A static statue can stay. Disable network feeds, sign-in and unbundled media.
3. Connect the visitor once the world is ready. Choose **one** loop below. A game can keep its own clock, postprocessing and quality settings.
4. Write four regular files under `ooga/connected/`. The installer reads these files plus any explicitly listed assets. It runs no package scripts and loads no remote website.

### 1. Describe the land in `land.json`

Keep the listing ID and repository. A matching local installation replaces that link in the pilot.

```json
{
  "protocol": 1,
  "id": "bell-tower",
  "slug": "tower",
  "name": "Bell Tower",
  "description": "Walk across the village square and ring the tower bell.",
  "repository": "your-handle/bell-tower",
  "bodies": { "oldest": "hero-1", "newest": "hero-1", "older": "upgrade", "newer": "previous" }
}
```

The optional `slug` sets the shareable path. The example opens at `/x/tower`. Without a slug, the ID supplies the path, as in `/x/breakwater`. Keep the slug stable across releases. IDs and slugs use up to 48 lower-case letters, digits and single internal hyphens. The prefix `world-` is reserved for IDs. The installer rejects duplicate IDs and duplicate paths, including collisions with default paths.

Omit `three` like Breakwater to use the SDK's [exact Three.js pin](versions.mjs) on each build. If you declare `three`, it must match that full version, including the patch. An explicit version needs updating when the SDK pin changes. The installer rejects `^`, `~`, ranges, tags, URLs, unknown keys and unsupported protocols. Keep the ordinary HTTPS URL and release status in the [cave connection record](../../docs/cave-connections.md).

The optional `bodies` declaration above matches the SDK defaults. Only `hero-1` renders today. Both endpoints are required if you declare a range. For an older look choose `upgrade` or `default`. For a newer look choose `previous` or `default`. The host resolves the body before entering the game. It shows the visitor a notice if their look changes. The land keeps the same player and attachment bindings on updates. Use `v.player.isDefault` and `v.player.version` to inspect the displayed body.

This field belongs to the local pilot’s `land.json`. List supported versions in release notes. The public schema 1 `cave-connection.json` still rejects extra fields.

Each game receives one verified `THREE` in its own frame. Use it for every scene object and camera. If your own build uses esbuild with bare `three` imports, put `module.exports = THREE;` in a local `three-global.cjs` and use `alias: {three: "./three-global.cjs"}` in the connected build. Resolve any addons separately from the matching version. Never bundle a second Three.js or load scripts from a CDN.

### 2. Give the visitor a canvas in `body.html`

```html
<canvas id="view" tabindex="0" aria-label="Bell Tower"></canvas>
<!-- OOGA -->
```

Keep your game UI alongside the canvas. Include the marker once for the reticle, cursor, pet return, movement stick, jump, perspective and optional action. The upper right belongs to the host's return button. Breakwater uses the lower-level API with custom widgets and the separate `<!-- AIM -->` and `<!-- EQUIPMENT -->` markers.

### 3. Fit the visible game in `style.css`

```css
#view { display: block; width: 100%; height: 100%; touch-action: none; }
#land-root { --ooga-accent: #ffa920; --ooga-ink: #161526; }
```

The SDK sizes `#land-root` from the host in CSS pixels and places the shared buttons inside it. Fixed overlays are relative to that box. Use `@container (max-width: 800px)` and `cqw` for custom panels. The frame's own `innerWidth`, `vw` and media queries can report a larger viewport on phones. Keep the bottom corners free for movement and jump in both portrait and landscape.

### 4. Connect the game in `game.js`

The installer supplies the SDK and Three.js. Build one classic script containing your scene code and the following call. Here `world` represents your game's own functions. Distances are metres, with Y up. Ground height and collision are queried at world coordinates.

```js
const visit = attachOogaGame(THREE, {
  scene, camera, renderer,
  spawn: world.spawn, // walkable {x,z}
  groundAt: (x,z) => world.groundY(x,z),
  walkable: (x0,z0,x,z) => !world.blocked(x,z),
  rules: {pets:true, weapons:"none", jetpack:false, abilities:false},
  paused: () => world.dialogueOpen || world.busy,
  ready(v) {
    world.speaker = v.player.handle;
    world.startLoop(tick);
  },
  action: {
    label: v => world.atBell(v.position) ? "Ring the bell" :
      v.walking ? "Stop walking" : "Walk to the tower",
    run(v) {
      if (world.atBell(v.position)) { v.stop(); world.ringBell(); }
      else if (v.walking) v.stop();
      else v.walk(world.findPath(v.position, world.bell));
    }
  },
  dispose: () => world.stopLoop()
});

function tick(dt) {
  visit.step(dt); // seconds, once per frame, before interactions
  world.update(dt, visit.position, visit.velocity);
  renderer.render(scene, camera);
}
```

**For swimmable water**, give `groundAt` the solid bed, ramp or deck height. Add `waterAt(x,z)` returning the water surface in metres or `-Infinity` outside the water. Leave enough submerged ramp for a swimmer to reach a dry step. Check walls against the solid bed in `walkable`. The SDK supports the Ooga at swimming depth and uses the Mempool Rainforest pose and spray. It keeps the camera above the surface. Use `visit.player.state.swimming` for a wake and optional `onSplash(x,z,strength)` for entry ripples. Lands without `waterAt` use their existing ground directly.

**If the SDK should run the loop**, remove `world.startLoop(tick)`, `world.stopLoop()` and `tick`. Add this option instead. Movement and camera have already stepped when it runs.

```js
frame(dt, v) {
  world.update(dt, v.position, v.velocity);
  renderer.render(scene, camera);
}
```

- The SDK adds the player to the scene, applies the entry view, focuses the canvas, updates the camera and handles revisions and departure. Use `changed(v)` to refresh other UI. `v.leave()` requests a return. Register extra listeners with `{signal:v.signal}` so they detach on exit. Release your own resources in `dispose`. The adapter disposes the renderer and player.
- `v.position` is the Ooga's feet, adjusted for body height. `v.velocity` is in metres per second. Both vectors are reused. Copy them into existing state before your NPC, traffic and distance checks. Keep features that depend on the original character in the standalone game until they support visitors.
- Supply `resize(w,h)` if your renderer has a custom pixel ratio or postprocessing targets. This replaces the default `renderer.setSize(w,h)`. Store both CSS dimensions for later quality changes. The SDK still sizes controls and the pilot.
- `action` is optional. Its label runs every frame. Return an empty string to hide it. Click, tap or press Enter on the focused canvas. `v.walk(points)` takes a path of world-space points. Manual movement, a blocked route, pet control and pauses cancel it. The game decides when an interaction is in range. Pause during conversations and keep the game's own dialogue buttons active.
- For a custom HUD or protocol callbacks see [connectOogaLand](visitor.js) and [Breakwater](https://github.com/w-s-bitcoin/breakwater/blob/rock/game.js). For a standalone game run `node experiments/player-sdk/build.mjs` to get the module and controls under `untracked/player-sdk/`. Supply your own supported Three.js instance and use [createOogaSDK](README.md#host-a-player-locally).

### Land abilities and interactions

Add either or both options to the same `attachOogaGame` call. An ability is a timed action on **T**, **LB** or its own button. A contextual action uses **Enter** or the prompt. A land can turn off the character’s own signatures with `rules.abilities: false` and still offer its own ability.

```js
ability: {
  label: "Dash", activeLabel: "Dashing", duration: 0.55, cooldown: 1.6,
  dash: { speed: 17, acceleration: 16, turn: 4 },
  enabled: v => !world.busy,
  start(v) { world.startTrail(v.position); },
  end(v, reason) { world.stopTrail(reason); }
},
action: {
  label: v => world.atBell(v.position) ? "Ring the bell" : "",
  run(v) { world.ringBell(); }
}
```

- Set a positive duration in seconds. Cooldown runs from activation and defaults to duration. It must be at least as long as duration. The SDK stops the guided walk on activation. Check `v.actions.active` in your frame to drive local effects. An end reason is `complete`, `blocked` or `cancelled`.
- Omit `dash` for an effect with ordinary movement. With it, the visitor starts in the direction they face. Speed is in metres per second. Optional acceleration and turn rates control how quickly the visitor reaches that speed and turns toward movement input. Both default to zero for instant speed and a fixed heading. The pilot and crew handle movement and collision. A dash requires grounded, unaimed movement.
- Return an empty prompt to disable interaction. For a hold, start on `run(v)` and add `release(v, cancelled)` to finish on release or abandon it on cancellation. Keep the effect local until a real release. The SDK checks range again at activation, blocks interactions during the ability and suspends actions during dialogue or pet control. Escape, loss of focus and departure cancel active input.
- The default controls include both buttons. For your own HUD, pass a button element as `button` on either option and optionally a child element as `action.text` to preserve an icon. A land without a binding leaves that slot unused.

### Weapon interactions

Pass the following optional callbacks to `attachOogaGame` or `sdk.open`. Breakwater uses all three for its bell.

- `onStrike(charge)` runs once for a committed melee strike after movement. Test reach here. For revision 3 the slash and backhand report 0 and the spin reports 1. Revisions 1 and 2 report the held charge from 0 to 1. Cancellation and rifle bashes produce no strike.
- `aimSurface(end, x, y, z)` can shorten the camera ray to a visible surface. Modify the endpoint in place. Aiming alone should never activate a target.
- `absorbProjectile(x, y, z, end)` checks a moving round from the previous position through the new endpoint. On contact, move the endpoint to the impact, trigger the effect and return true to stop the round. Return false on a miss. The engine reuses both callbacks' endpoint objects.

### 5. Attach optional props

Use `const release = visit.attach("leftHand", lantern)` in `ready(visit)` or during play. Call `release()` when the visitor puts it away. The [attachment guide](README.md#attach-a-prop) covers hand, head, back and mouth placement. [Breakwater's lantern](https://github.com/w-s-bitcoin/breakwater/blob/rock/ooga-three.js) shows how a land can keep a lamp upright as the hand moves.

## Package assets and keep ownership

Keep the source in a repository you control. A builder with several games can use separate repositories or separate package directories. Give each land a stable ID. Your character repository stays independent of these releases.

For large files, optionally include `assets.json` in the connected package. It maps flat filenames to lowercase SHA-256 digests of their raw bytes. Supply the regular files alongside it. The pilot accepts up to 128 MiB of listed files per land. The installer embeds verified bytes as base64 in inert elements keyed by filename. The [Breakwater packaging script](https://github.com/w-s-bitcoin/breakwater/blob/rock/build.mjs) shows the format. Keep downloads and any build tools on the builder side.

Send the operator your repository, full source commit and finished package for review. The operator [installs the snapshot](../land-host/README.md#what-links-a-repository-to-obl) and chooses the hosting domain. A new push needs a new review before players see a change.

## Try the listing locally

Use Node 22, npm and tar. From the OBL fork, point `--land` at your reviewed package. Repeat the option to install more lands. The first build fetches and verifies the pinned Three.js archive.

```sh
npm run build
node experiments/land-host/build.mjs
node experiments/land-host/contract.mjs
node experiments/land-host/build.mjs --travel --land=../bell-tower/ooga/connected
```

Open [₿IFRÖST](http://127.0.0.1:8160/) and use **Menu → Map → Places → Independent lands**. Check each entry appears once and verify the source links. Walk, drag, switch views, interact, return and reenter. Check the stick and actions at phone width and after resizing. Try a permitted pet and make sure a disabled feature stays off after a look change. Stop both listeners with Ctrl+C.

## Local travel consent

The local host serves the chamber and each game on separate origins. The preview has one local identity from the selected character file. Use a public fixture you have permission to share.

The chamber asks before starting the game. In `ready(v)`, inspect `v.arrival`. A direct `connectOogaLand` adapter receives the same value in the second argument to `open`.

| Mode | What your game receives |
| --- | --- |
| No travel service | `arrival` is null. The existing offline preview still sends the local look. |
| `guest` | The land ID, a standard Guest Ooga and the camera view. No personal look, player ID or live subscriptions. |
| `local` | The land ID, a player ID (`subject`) specific to this land and server run, the public handle and initial character revision. Normal appearance updates follow for this visit. |
| `account` | The land ID, a stable land-specific `subject`, public handle and initial body digest. The digest is null for a generated Ooga. |

The [loopback service](../land-host/travel-server.mjs) pins the release, route and starting revision. The host exchanges a 30-second single-use code with an S256 proof before creating the frame. The code and verifier stay out of the game, browser history and persistent storage. Cancel, Back and withdrawal stop the visit. A fresh visit needs a fresh decision.

Anyone running the local preview can choose its fixture identity. Ordinary Map links share no visitor data.

## Account travel

In the [account pilot](../land-host/README.md#test-account-travel), the chamber uses OBL's existing sign-in session. The player chooses whether to share their Ooga after signing in. Use the same SDK entry point for all modes. Keep guest and standalone play available. Leave login, approval and return navigation to the chamber.

The Worker scopes `subject` to the land ID and operator repository. The public handle can still identify a returning player across lands. Use `v.arrival` for the local experience only. Never accept it as proof of ownership, a purchase or room membership on a server. The chamber keeps the session, one-time code and verifier. A change of signed-in account observed by the chamber ends the personal visit.

## Shared rooms

Add `"multiplayer": true` to `land.json` and ask the host to enable rooms for the release. [Try two local players](../land-host/README.md#two-player-room-preview). Each visitor opts in from the chamber. Solo and guest visits keep `visit.room` null.

Pass the same callback to `attachOogaGame` or `connectOogaLand`. The former also exposes the latest snapshot as `visit.room`.

```js
function roomChanged({status, self, players}) {
  const panel = document.getElementById("players");
  panel.textContent = status === "joined"
    ? players.map(p => p.handle + (p.id === self ? " (you)" : "")).join(", ")
    : status;
}
```

Each change replaces the entire read-only list. The local player is included. IDs last for one connection. Discard stale players when the status changes to `reconnecting`, `offline`, `full` or `replaced`. The chamber handles retries and closes the socket on return. A second tab with the same identity takes over its seat.

Keep local play running while the chamber reconnects. On the next `joined` snapshot, use the new seat and current flags. Discard queued inputs, old room callbacks and unfinished duels. Voice and streaming require a fresh choice. If retries run out, the player can return to ₿IFRÖST and enter again.

Keep stepping the visitor and drawing its existing Three.js group. The SDK adds the other Oogas, nameplates, equipment and pets automatically, even without a roster panel. It uses OBL's generated sculpt for an owner without a custom publication. `visit.player.remote(id)` returns the current presentation body or `null` while loading, for yourself or after departure. Look it up again after a change. Never use the drawing as proof of a hit, ownership or permission.

Use the first joined snapshot's zero-based `slot` to select a safe spawn, as Breakwater does on the pier. Avoid moving the player again on roster changes and reconnects. Only the chamber opens sockets.

## Proximity voice

Request nearby voice with `"multiplayer": true, "proximityVoice": true` in `land.json`. The operator reviews and enables the release with `--rooms=breakwater --voice=breakwater`. Replace both IDs for your own land. A verified self-hosted server takes the setting from the signed release scope. If you manage sign-in yourself, pass `voice:true` to `createLandRoom` only for an approved release. Serve the generated `/land-voice.js` on the chamber origin with a JavaScript content type. Keep the game frame's microphone permission disabled.

The chamber supplies **Join voice**, **Turn mic on**, **Mute mic** and **Leave voice**. Joining starts in listen-only mode. The SDK uses the existing Ooga positions in metres. No new callback or audio code belongs in your game. A participant hears other voice participants closer than 12 metres in 3D, subject to any shorter OBL hearing preference. This uses reported positions, so it does not guarantee privacy or account for walls. Treat audio as accessible to the approved server operator.

The [local preview](../land-host/README.md#test-nearby-voice) uses a small-room relay over the authenticated room socket. Each active speaker sends up to 25 frames per second of 16 kHz mono audio, about 16 kB/s before transport overhead for each receiving connection. Budget for fan-out. The pilot drops stale and backlogged frames. Production use needs measured capacity limits, moderation and network testing. A larger service can replace this relay behind the chamber without changing land code.

## Ooga Chat Go Live

To rehearse with two players from a clean folder, run

```sh
npx --offline --yes ./create-obl-land-1.6.0.tgz sunlit-cove --stream
```

Join the shared room as Ember. Press **Open Tide’s window** and join as Tide in the same browser profile. Keep both windows visible. Choose **Go Live** as Ember and **Watch gameplay** as Tide. Move Ember, open a player card and compare the video with the world. The card stays private. Pause, resume, close the viewer and stop the stream. The players stay in the room. You can combine `--stream` with `--voice-test` and `--duels`.

The local preview uses Ooga Chat’s capture and playback controls with test accounts and an in-browser WebRTC relay. The meadow provides video only. Nearby voice is separate. Reopening without `--stream` disables the preview, even for a declared land. Existing projects also need the following manifest and public-frame callback. Local access grants no hosting permissions.

Starting with SDK 1.3, request `"gameplayBroadcast": true` alongside `"multiplayer": true` in `land.json`. Set your SDK minimum to `1.3.0` if you use these methods. The operator must approve this release for streaming, shared rooms and the OBL shell. Eligibility, Start, Watch, mute, Stop and resuming after a privacy pause belong to OBL.

For `attachOogaGame` with an SDK-driven `frame`, supply `gameplayPublic: visit => inPublicWorld`. Return true only immediately after the public world was drawn. The SDK skips paused views. With your own render loop call `visit.broadcastFrame()` directly after each draw, including changes to private views.

For `connectOogaLand`, keep the returned channel. Supply the world canvas immediately after rendering, before compositing any private content. Call `broadcastFrame(null)` **before** opening a private view, entering a loading screen or suspending your loop. Pass a separate, optional `gameSound` function returning a Web Audio node for public effects. Keep that bus free of speech, private prompts and unlicensed material. A browser without the audio bridge can share silent gameplay.

```js
const visit = connectOogaLand({ ...callbacks, gameSound: () => publicEffects });
function draw() {
  if (inPrivateView) {
    visit.broadcastFrame(null);
    return drawPrivateView();
  }
  renderer.render(world, camera);
  visit.broadcastFrame(renderer.domElement);
}
```

Keep the HUD in the document or render it separately. OBL can limit the type, size and timing of frames. It cannot decide whether a pixel or sound from builder code is private. Review this boundary for each release. The chamber requests at most one outstanding picture. Leaving the room closes that channel. No stage, device or account access is delegated. See the [two-player walkthrough](../land-host/README.md#test-go-live-in-breakwater).

## Optional duels

Keep the normal visitor weapons and add these fields to `land.json` for a flat, open arena. Coordinates are in metres. The floor is the walking height for the Ooga's feet. Keep walls, cover and moving props outside the rectangle. Breakwater uses the clear section of the pier.

```json
{
  "multiplayer": true,
  "duelArena": { "name": "Breakwater Pier", "x": [-1.6, 1.6], "z": [-2.3, 8.6], "floor": 0.067 }
}
```

The operator must also approve the arena. [Test both players](../land-host/README.md#two-player-room-preview) with `--rooms=breakwater --duels=breakwater`. Omit the second flag for a peaceful room. Guest and solo visits stay peaceful. A land that disables visitor weapons should omit the arena.

The chamber owns challenges, acceptance, the countdown, health, yield and the result. Players fight with the usual melee and rifle controls. The SDK lends ammunition for the match and restores the previous loadout on exit. The room decides hits and outcomes using the latest positions, weapon states and attack inputs. It accepts no damage, hit or score claims from a game. Movement and equipment are still reported by clients. Use this for friendly matches. Ranked play and prizes need authoritative movement, equipment and terrain checks.

No game callback is required. For local presentation, read `visit.duel` or pass `duelChanged(state, visit)` to `attachOogaGame`. A custom loop can use `connectOogaLand` with `duelChanged(state)`. The snapshot applies to the local participant only. Clear effects when the state is null, the phase changes or the visit ends.

```js
function duelChanged(state) {
  if (state?.phase === "active") showArenaLights(state.hp, state.opponentHP);
  else hideArenaLights();
}
```

### Run your own room server

You can host your own chamber, game files and backend. The [server adapter](room-server.mjs) runs from this checkout with standard WebSockets and Web Crypto. It needs no Cloudflare binding, OBL login or paid OBL service. The [Deno preview](../land-host/room-preview.mjs) uses this exact adapter with two local identities. Keep those fixture identities on loopback.

```js
import {createLandRoom, PROTOCOL} from "./experiments/player-sdk/room-server.mjs";

// Once per release and room, on the server. Omit duelArena to disable duels.
const room = createLandRoom({duelArena: reviewedArena});
const timer = setInterval(() => room.sweep(), 1000);

// After verifying the origin, sign-in and permission for this exact room,
// negotiate PROTOCOL on upgrade and call this with the open socket.
function connected(socket, visitor) {
  room.join(socket, {
    subject: visitor.opaqueId,
    handle: visitor.publicHandle,
    revision: visitor.approvedBodyDigest ?? null
  });
}
// On shutdown close the sockets and clearInterval(timer).
```

Use a stable private string for each account, a unique public Ooga handle and the SHA-256 hex digest of an approved public character, or null for a generated Ooga. Supply these values from your own server. Keep all sockets for a room on one process. Sessions and match state end on restart. Close sockets on logout or revocation. Your service owns authentication, character delivery, origin checks, rate limits, moderation, uptime and costs.

Keep your game sandboxed. Your trusted chamber connects to your own admission and WebSocket routes. The [reference client](../land-host/room-client.js) shows where those routes connect to the SDK. A self-hosted account is local to your service. Never request an OBL session cookie or include a private key in a game package.

### Welcome verified OBL players

Use this optional integration when OBL handles sign-in and your server runs multiplayer. [Try the two-player preview](../land-host/README.md#verified-self-hosted-preview). Use the same game code and `"multiplayer": true` declaration as an OBL-hosted room. The operator approves a dedicated room URL separately from your land package. OBL issues a proof only for an approved release. Listing a website alone gives it no account access.

```js
import {createVerifiedLandRoom, PROTOCOL} from "./experiments/player-sdk/room-server.mjs";

// Server startup. Load trusted configuration from the installation.
const room = await createVerifiedLandRoom({issuer, release, publicKey});
const timer = setInterval(() => room.sweep(), 1000);
// Check Origin against issuer and the path against release.roomURL.
// Negotiate PROTOCOL on upgrade. Pass the open socket without a player name.
function connected(socket) {
  room.accept(socket);
}
```

Use a dedicated WSS endpoint and pin the chamber origin, exact approved release record and public verification JWK out of band. The [loopback operator](../land-host/operator-preview.mjs) demonstrates the upgrade. Close sockets and clear the timer on shutdown. Keep rooms for local accounts separate from rooms for verified visitors.

The adapter sends a random challenge for each connection. The chamber returns an OBL-signed response for that connection. The room verifies the response before adding the player and renews it during play. A failure ends room membership. A reconnect must prove identity again. The operator sees the land-specific subject, public handle, public body digest and normal multiplayer data. Your frame receives the same `visit.room` snapshots either way. A room cannot use the proof to write to OBL inventory, start voice or authorize a purchase.

### Adopt future SDK changes

The pilot packages the SDK into the installed game file. Pin the checkout commit used by the installer and the server adapter. `protocol: 1` identifies the integration contract. The optional `three` field checks the renderer pin. The [release controller](../land-host/ROLLOUT.md) checks SDK compatibility independently. Inspect `sdk.version` and `sdk.primaryCombat` on the object returned by `createOogaSDK`.

Protocol 1 packages without an SDK range accept stable 1.x releases. To specify an inclusive minimum and exclusive upper bound, add these optional fields to `land.json`.

```json
{
  "sdk": { "min": "1.0.0", "before": "2.0.0" },
  "primaryCombat": 1
}
```

Set `primaryCombat` to keep a shared swing while updating other parts of the SDK. A custom sword using the primary slot still follows shared timing. The host can also pin a revision. If the two pins disagree or a revision is unavailable, the installer declines the upgrade. With no pins, new builds on SDK 1.2.0 use revision 3. Older installed releases without a recorded revision keep revision 1.

| Revision | Strike duration | Minimum interval | Primary damage | AK body / head |
| --- | --- | --- | --- | --- |
| 1 · classic | 30 ms | 220 ms | 10 / 20 charged | 4 / 10 |
| 2 · heavy | 60 ms | 320 ms | 14 / 28 charged | 4 / 10 |
| 3 · combo | 200 / 220 / 550 ms | 500 ms, 550 after a spin | 17 / 17 / 34 | 4 / 6 |

Tap for a slash, backhand and spinning finisher. A single early tap waits for the next cut. A held press waits for release. The room counts consecutive contacts and awards the finisher. A miss, weapon swap or gap of 1.1 seconds resets the chain. Revision 3 allows up to 100 ms of early delivery across the chain and ignores how long a button was held.

The release selects the adapter for both visitors. Standalone builds use `ooga-three-1.mjs` for the default, `ooga-three-1-combat-1.mjs` for classic or `ooga-three-1-combat-2.mjs` for heavy. When managing your own sign-in, pass the adapter's `oogaPrimaryCombat` to `createLandRoom` as `primaryCombat`. Verified rooms use the reviewed release automatically. Deploy the matching room service first.

A game that owns the entire attack can disable visitor weapons and implement its own animation, timing and adjudication. The standard hosted duel arena requires visitor weapons.

For example, the [SDK assembly](assemble.mjs) includes OBL's pilot and crew. A compatible primary swing animation change reaches every land using that shared motion when its operator rebuilds and deploys the installed file. OBL can reuse the owner's reviewed source package for hosted games. A builder serving their own files chooses when to rebuild. A running tab keeps its existing code. Publishing a change to OBL alone leaves earlier installations untouched.

Use `onStrike` for effects such as Breakwater's bell. The SDK reports a committed swing and the land decides what it touches. A custom attack with its own animation or timer retains that logic. If charge, reach, cooldown or damage changes, review [the duel server](../../worker/src/land-duels.js) too. It validates attacks separately. A new combo step or hit type can also require a compatible change to the [wire format](../../worker/src/land-wire.js).

1. Keep a working build and its matching room configuration. Existing installed files keep their bundled runtime.
2. Try the new SDK commit in a preview. Compatible fixes to the camera, controls or animation can ship through a rebuild without changing your game source. Optional features can add callbacks or manifest declarations. Continue to support visitors who decline a feature.
3. For a new network feature, upgrade the room to understand it before enabling the client. Keep previous messages working or use a new protocol and a separate room. Test the previous and candidate builds, guest play, two players and reconnect.
4. Review the new artifact, publish its matching catalog and server configuration together, and drain existing rooms. A different installed file changes the identity scope. Roll back the artifact and configuration together.

## Shared interactions

Use a pulse for a momentary effect and a switch for something a late visitor should see. Each release assigns its own numeric keys from 0 through 15. The two sets are independent. Breakwater uses pulse 0 for the bell and switch keys 0 and 1 for the lighthouse and windmill.

```js
// Pass these callbacks to attachOogaGame or connectOogaLand.
function roomChanged(room) {
  if (room.status === "joined") {
    showLighthouse(Boolean(room.flags & 1));
    runWindmill(Boolean(room.flags & 2));
  }
}
function roomPulse({player, key, value}) {
  if (key === 0) playBell(value / 100, player.handle);
}
// Call on local contact only. Peers play the effect without sending it back.
function hitBell(visit, power) {
  playBell(power, visit.player.handle);
  visit.room?.pulse(0, Math.round(power * 100));
}
function lightLighthouse(visit) {
  if (visit.room?.status === "joined") visit.room.activate(0);
  else showLighthouse(true);
}
```

- `pulse(key, value)` accepts an integer from 0 to 100, default 100. The room supplies the sender, limits each seat to ten pulses per second and drops excess or congested pulses. Only other present players receive them. Never use a pulse for state that must survive a disconnect.
- `activate(key)` requests a one-way switch. Apply `flags` from each joined snapshot, including the first one. The room merges simultaneous requests, ignores duplicates and resets on normal last departure. The [elastic pilot](../land-host/OPERATIONS.md#recovering-a-shared-room) can restore recent switches after a service interruption. Keep solo progress separate. A true return value means the SDK submitted a request locally. Only the snapshot confirms it.
- Both calls require an active room. Guest and solo visits have no room. Each callback gets the current visit as a second argument when using `attachOogaGame`. A custom loop can keep the latest snapshot passed to `roomChanged`.

Use these for cooperative scenery. A participant may request any slot. The service cannot verify location, weapon contact, damage, purchases or rewards. Keep such decisions in a trusted game service. No voice, inventory writes, chat or arbitrary event data travel through this channel.

## Sound and navigation during a visit

The host fades out the chamber's Web Audio when the visit starts. It restores the current OBL mix on return, cancellation or failure. The visitor's saved preferences stay intact. After consent the host delegates audio playback to the selected frame. The land can prepare its own audio at startup. If the browser suspends it, resume on normal pointer, touch or keyboard input and release it in `dispose`.

For an approved OBL-hosted visit the operator can enable [the OBL menu and voice links](../land-host/README.md#keep-the-obl-menu-and-voice-links) with `--shell=breakwater`. The host keeps its menus, panels, notifications and linked voice in the parent page. Nearby voice requires a separate join. Do not implement a second OBL menu or request microphone access.

With `connectOogaLand`, implement the optional `shellChanged({volume,width})` callback for a custom HUD or sound. It may run before `open` and again when the rail or mixer changes. Cache the game volume (0 through 1, including mute) and apply it to the output gain. Use the available width in CSS pixels to the left of the OBL buttons for your title. Keep standalone defaults when the host sends no callback. Breakwater applies this to the bell and collapses its title to a logo on narrow screens. Voice data stays in the host.

Share [the directory](http://127.0.0.1:8160/x/) or a land's `/x/<slug>` path on the preview server. The host keeps release files off the chamber origin. The build writes a static entry for each installed land. A direct link or reload starts a fresh visit through the chamber with the local visitor. No character data or game progress travels in the link.

Choosing **Visit** adds a browser history entry. Back returns to the directory or chamber you came from. Forward starts a new visit. Use **← ₿IFRÖST** or `v.leave()` to return from a direct link. The [host router](land-routes.js) resolves only installed entries from the Map. The game stays in its sandbox. The generated frame file cannot start a visit by itself. An ordinary independent site still opens its own URL in the same tab.

## Publish a pilot package

Local development works without a GitHub App. For hosting, request an invitation for your land ID and public personal repository. The live pilot currently uses the App owner's account. Once installers are enabled for your account, select just your land repository in **OBL Lands**. This separate App reads contents and metadata. Never share a key or a token.

### Automatic stable releases

For a repo with a committed `ooga/connected`, set the exact `owner/repository` in `land.json`. From the directory containing the archive and your project, run this once.

```sh
npx --offline --yes ./create-obl-land-1.6.0.tgz sunspire --release-workflow
```

Review and commit `.github/obl-package.mjs` and `.github/workflows/obl-land.yml`. Setup preserves existing edits. Each stable tag you push, such as `v1.0.0`, lets GitHub Actions publish `obl-land.json.gz` using your repository's workflow token with contents write access. Keep tag creation restricted to trusted maintainers. The separate read-only OBL App can then discover the latest release for review. Each update needs a fresh tag and approval. You can keep using your own build pipeline if it produces the same package.

### Manual builds and prereleases

1. Build your connected directory from a clean source commit in your own environment. Set `land.json`'s `repository` to the exact GitHub owner and repository name. Check that the directory contains only your game files and licensed assets. Keep player profiles, private keys, test data and standalone fitting rooms out.
2. Set `SOURCE_COMMIT` to the full commit SHA in the **land repository**. From the directory containing the verified archive, supply a project with an `ooga/connected` directory and a fresh output directory.

```sh
npx --offline --yes ./create-obl-land-1.6.0.tgz sunspire --release=v0.1.0-pilot.1 --commit="$SOURCE_COMMIT" --out=./sunspire-release
```

3. With your own GitHub account, create a release tagged at that same commit. Use a simple tag such as `v0.1.0-pilot.1`. Attach `obl-land.json.gz` and include any required attribution. For a public test choose **Set as a pre-release**. Publish only when ready to share the package publicly. A [draft](https://docs.github.com/en/rest/releases/releases#list-releases) is invisible to this read-only App.
4. Send only `submission.json` from that output directory for [review](../land-host/ONBOARDING.md). The operator checks your release independently and approves each capability. Publishing a tag leaves the running game unchanged. Use a fresh tag for each update.

The pilot charges the hosting builder a fixed subscription. Players and listeners join free. Local development and self-hosted rooms need no hosting subscription. A hosted land can stop accepting visits if its included budget runs out. The pilot never bills overages.

## Review and release

- The [installer](release.mjs) checks metadata and syntax, then builds a content-addressed local page. Its fixed launcher decodes the game only in an opaque sandbox. The policy pins script and style hashes and blocks external connections, child frames, forms and workers. Avoid dynamic imports, remote assets and inline event handlers. Package assets as data or use the [Breakwater build](https://github.com/w-s-bitcoin/breakwater/blob/rock/build.mjs) as the reviewed asset pipeline.
- The [host](land-host.js) accepts one channel from the active frame. The visitor receives a public character bake, its digest, the active look, camera preferences, viewport and a local weapon selection hint. No sign-in token, account record, private outfit collection, voice or inventory write access crosses. The returned camera is validated. The chamber releases the subscription, port and frame on departure.
- Review the exact release, source, resources, data use, controls and exit before installing it. Hashes identify bytes. They cannot establish authorship or prevent a game consuming excessive CPU or GPU. This local pilot has no public upload service. Production needs release approval and revocation and resource limits.
- A shared OBL [Map listing](../../docs/cave-connections.md) requires maintainer approval and release review. It currently gives a site an ordinary link. The fork's rooms, voice and duels require separate operational review before live use. Authoritative equipment and builder billing still need backend work.
