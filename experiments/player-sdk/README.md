# OBL player SDK

[Create a playable land](BUILDERS.md#create-a-playable-land) · [Play Breakwater through ₿IFRÖST](../land-host/README.md) · [Connect another land](BUILDERS.md#start-with-an-existing-game)

Run `npx --offline --yes ./create-obl-land-1.5.0.tgz sunspire` beside the starter archive to create and play a local Guest project. Add `--multiplayer` for [two local accounts](BUILDERS.md#try-two-local-players), `--voice --duels` for [nearby voice and duels](BUILDERS.md#try-proximity-voice-and-duels) or `--stream` for [Ooga Chat Go Live](BUILDERS.md#ooga-chat-go-live). From this checkout, `npm run land -- sunspire` builds from source and creates a sibling project. Change the example's `game.js`, save and refresh.

This unofficial pilot uses OBL’s pilot, controls, crew, pet movement, camera, character validator, body renewal, wardrobe, hat fitting, personal motions and auras. The host installs reviewed local packages. Solo play remains the default. [Test a shared room](../land-host/README.md#two-player-room-preview) with two local visitors.

## Package the offline starter

On the maintainer's machine, run `npm run land:pack` with Node 22, npm, tar and internet access. The packer checks the Three.js pin against npm and GitHub advisories, verifies the archive and stages an explicit file list. It writes a private npm tarball and a SHA-256 checksum in `untracked/land-starter/dist/`. It never publishes them.

Run `npm run land:check` with Node 22.13+ and Deno 2 after packing. It installs the local archive offline with a fresh npm cache, compares each combat profile against a source build and checks travel for two fixture accounts. The starter has its own version so a CLI change can ship with the same SDK. Bump `starterVersion` before distributing changed bytes and provide a trusted digest. An existing offline archive keeps its original versions.

## Play the demo

Follow the [host guide](../land-host/README.md#play-the-example) to build the standalone game and serve a reviewed snapshot from [Breakwater's repository](https://github.com/w-s-bitcoin/breakwater). Open [the directory](http://127.0.0.1:8160/x/) and choose **Breakwater**, or start at [the land](http://127.0.0.1:8160/x/breakwater). Choose a visitor and use **← ₿IFRÖST** to return.

- Move with WASD, the arrow keys, both mouse buttons together, or the left stick. Run with left Shift. Space jumps, and a second press double jumps. On touch use the movement stick and the action button.
- Turn with Q/E or drag. R/F pitch the view when free. Scroll or pinch to change camera distance, or tap the perspective button. Press 0 to reset. X toggles combat. Hold right mouse to aim, tap right Shift to swap shoulders, and press Tab to free the mouse. Escape returns from pet control or releases the view.
- Press P to drive or ride a companion, Shift+P to drive it alone and P again to return. J puts on or removes the jetpack. Hold Space to fly and watch the fuel meter. Use the Ooga’s signature key or its matching button, such as B to extend or retract the apple’s legs.
- Use 1/2 for owned weapons, G or the weapon icon to switch, V to strike or fire, and F to bash with a rifle in combat. In combat use left mouse. Hold the weapon icon with a mouse or use Hit / Shoot on touch. R or the magazine button swaps magazines. Press Space by the bananas to reload. The demo lends a jetpack, one spare magazine and practice ammunition locally. Try **Walk to the bell** and hold the action button nearby. You can still ring it in an unarmed land.
- A standard gamepad uses OBL’s on-foot controls with the hub’s gorilla switch unbound. Left stick moves, right stick looks, A jumps, View toggles combat, triggers aim and fire, Y switches weapons and D-pad up toggles the jetpack. This offline build has no account, remapping panel, gorilla, game-specific actions or invitations.

The first build verifies the pinned Three.js archive and the [Poly Haven assets](https://github.com/w-s-bitcoin/breakwater/blob/rock/coast-assets.json). Keep generated files in `untracked/breakwater` local. The connected build uses a separate hostname per land.

## What crosses

The chamber owns the active look. [watchOoga](crossing.js) listens for character and equipment changes, sending the body once and on replacement. Snapshots contain active clothing, the selected pet, visibility and personal motion. The offline fixture uses a local bake and optional published pet and movements. It has no signed-in account or live publication feed. A stored outfit book cannot tell the pilot which outfit is currently equipped online.

[connectOogaLand](visitor.js) receives updates through the visit’s private channel. An update with a new body is checked against its digest and owner. A land applies its rules to the latest appearance. Returning closes the frame and subscriptions, keeping the OBL chamber and restoring the visitor’s camera. Reentry starts fresh. The host accepts only the view and eligible pet control on return.

## Body compatibility

The host and SDK share [one resolver](character-versions.mjs). `hero-1` is the only installed body version. A connected game can omit `bodies` in [land.json](BUILDERS.md) to accept the SDK defaults. Three.js versions and body versions are independent.

The host passes `characterVersions.resolve(shelf, land)` a current revision with a `body` ID and an optional `previous` Map keyed by body ID. The result gives the `kind`, chosen `version`, `revision` and `reason`. A compatible revision wins. For a newer one the host can use the newest compatible previous revision. Older ones need every SDK upgrade step through the newest supported version. Missing steps, missing history and explicit default policies use the island’s generated Ooga. Unsupported bytes never enter the land.

The local host keeps one good revision per supported body version for one visitor in memory. Reentry can reuse it while the registry entry and account match. Reloading clears it. A malformed update retains the last good compatible look if available, including its pet selection and movements. Equipment and pet travel status still update live. Withdrawal, moderation or a change of owner or account ends the visit and clears the history. The guest’s private channel receives only the selected body or an explicit default instruction and the active public look. It receives no revision history. The host displays an explanation and keeps it in the return button’s tooltip.

Existing connected games using `attachOogaGame` need no player code changes. With `connectOogaLand`, forward the whole second argument to `sdk.open(bytes, {...options,...look})`, including `defaultOoga`. An explicit `null` with this host-supplied identity selects the generated model. Missing bytes on a later appearance packet leave the body alone. Raw imports still use the strict validator. A file cannot request the identity of a fallback visitor. The renderer exposes `player.version` and `player.isDefault`.

## Developer fitting room

Use the standalone fitting room by opening the generated `breakwater.html` with `#studio` appended to its URL to try the land rules, a local mallet or a different Ooga. **Return** opens the studio again. Escape closes it. Backtick toggles the scene meter.

**Import Ooga** starts a new visitor. **Update look** accepts a newer local character file with the same handle and owner. During studio play press U or drop one JSON file onto the canvas. When U is a signature key, use the drop or **Update look**.

Open **Appearance**. Select a saved outfit, change the hat and its size, choose a pet, or try a movement clip. **Original** restores the character’s own hat or companion. **No hat** and **No pet** explicitly remove them. **Sway (demo)** is an optional format 2 example. Tidewalker uses OBL’s default sculpt. A land’s Pets switch never overwrites the visitor’s choice. The gate frames large pets separately for the portrait. In the world, the engine uses the selected size.

To include a local [standard 2 character repository](../../docs/character-repos.md) in the offline preview, run

```sh
node experiments/land-host/build.mjs /path/to/character.json --profile=/path/to/ooga-characters
node ../breakwater/build.mjs . ../breakwater-build --standalone
```

Use a bundled OBL handle for the chamber. The profile must list the embedded character in `ooga.json`. The builder reads only the declared movements for that handle, pet collection and outfit book. The generated HTML contains these files' choices. Keep personal previews local. A saved preset alone does not say which hat is equipped.

Use **Load JSON**, **Update look**, U or a drop to try a local change. The gate accepts a character, `movements/<handle>.json`, `pets/pets.json`, `wardrobe/outfits.json` or the public equipment fields `{selection,size,wardrobe}`. Loading a book adds choices without equipping one. Only the current visit changes. Reloading restores the embedded profile. No account is read or written.

## Host a player locally

For a connected game, use [attachOogaGame](game.js) with the [existing-game walkthrough](BUILDERS.md). The adapter supports an existing render loop or a single managed loop, shared action and view buttons, dialogue pauses, paths, and a host-sized HUD. The lower-level player below also works offline without a visit channel.

Run `node experiments/player-sdk/build.mjs` to generate the module and minimal control HTML and CSS in `untracked/player-sdk/`. [assemble.mjs](assemble.mjs) reads the engine scripts in OBL order and uses the hub camera presets. For the full equipment HUD shown here, use the [demo markup](https://github.com/w-s-bitcoin/breakwater/blob/rock/index.html) and [build](https://github.com/w-s-bitcoin/breakwater/blob/rock/build.mjs). For minimal controls omit `equipment: true` and use the [builder example](BUILDERS.md).

```js
const sdk = createOogaSDK(THREE);
const player = sdk.open(characterBytes, {
  canvas, jump, width, height, spawn, groundAt, walkable,
  equipment: true, jetpack: true, spare: true, reloadPolicy,
  rules: { pets: true, weapons: "visitor", jetpack: true, abilities: true }
});
scene.add(player.pose);

// Once per displayed frame, before rendering the land
player.step(dt);
player.applyCamera(camera);

// At a boundary, move the same player into the next scene
nextScene.add(player.pose);
player.enter({ pets: false, weapons: "none", jetpack: false, abilities: true });
```

Independent lands receive the visitor’s Ooga. The hub’s gorilla selection stays in OBL. T and the left bumper trigger the land’s optional ability. Active pet control continues across a direct crossing when the destination allows pets. Entering a land without pets returns control to the Ooga. The pet follows again in a compatible land and P lets the player take control again.

The SDK registers its own shortcuts and polls the pad in `step`. Use `pause(true)` at the gate and `pause(false)` on return. `equipment: true` expects the demo’s button markup. The host supplies jetpack and spare ownership separately from land permission. Omit those options for a visitor with neither. A local reload source supplies `near(cave)`, `available(cave, rounds)` and `consume(cave, rounds)`. Without one the player can still swap an owned magazine.

Keep the terrain callbacks pointed at the active world. Call `resize(width, height)` when the viewport changes. Call `dispose()` when the visitor leaves for good. The SDK uses the engine's final head visibility and world transforms. Three.js supplies lighting and materials. Collision with scenery, game objectives, sound and HUD are land responsibilities. The contract compares a flat walkable surface with a direct run of OBL's pilot and crew. It does not exercise hub-specific occlusion, online play or every possible Ooga.

For [swimming](BUILDERS.md), add `waterAt(x,z)` above the solid bed supplied by `groundAt`. The SDK reuses Mempool's swimming pose and water spray with a depth limit for low faces. Read `rig.state.swimming` for wakes and pass `onSplash(x,z,strength)` for entry effects.

For a practice pile, call `const pile = sdk.bananaPile(100_000)`. Add `pile.object` to your scene, position it at the base, and call `pile.update(camera)` after the camera moves. The hub's layout builds a core and an instanced shell, using less detail at a distance. Use `pile.radius` to size a local reload area and `pile.core` for terrain sampling. The level is fixed and independent of OBL donations and balances. Call `pile.dispose()` on exit.

| Rule | During this visit |
| --- | --- |
| `jetpack: false` | End thrust and put away an equipped pack. Restore the pack on return without resetting fuel. |
| `abilities: false` | Disable the Ooga's signature action. Retract extended legs or power down and restore the selected form when allowed again. |
| `pets: false` | Release pet control and park the companion, even after a body update. |
| `weapons: "visitor"` | Restore the visitor's carried slot, ownership and ammunition. |
| `weapons: "none"` | Park both slots. Keep the land's noncombat interactions available. |
| `weapons: "local"` | Park both visitor slots and equip the trusted `primary` supplied by the land. [Example mallet](https://github.com/w-s-bitcoin/breakwater/blob/rock/ooga-three.js) uses OBL's melee system. |

The rules are independent. Jetpacks and abilities are allowed unless explicitly disabled. For a hosted implementation the room must check equipment ownership, permissions, movement and ability effects. A signature is a built-in OBL action selected from validated traits. New behaviors need trusted SDK support. No visiting character can define a weapon, grant permission or install code through its JSON. The SDK and game share an isolated frame during connected visits. A modified client can ignore local rules.

## Land abilities and interactions

Use the [builder example](BUILDERS.md#land-abilities-and-interactions) with `attachOogaGame`. For a custom game loop, call `player.bindActions({ability,action})` once after opening the player. Call `player.actions.refresh()` after each `player.step(dt)` when the world has caught up. Callbacks receive the player in this case. The higher-level adapter passes the visit and refreshes the controls automatically. [Breakwater](https://github.com/w-s-bitcoin/breakwater/blob/rock/game.js) shows a dash alongside a held bell interaction.

Use `actions.use()` and `actions.interact()` to request the same checked actions as a button press. Both return whether they started. `actions.active`, `remaining` and `cooldown` report the ability state in simulation time. `actions.cancel()` ends an active ability and cancels a hold without resetting the cooldown. The ability belongs to the visit. A look update keeps its state. A new visit starts fresh. Never use these local timers to authorize shared rewards.

## Attach a prop

In a connected game, call `visit.attach(point, object)` from `ready(visit)` or later. With `sdk.open`, use `player.attach`. Pass an unparented object made with the same Three.js instance. Use a group for several pieces. Place its origin at the grip or mounting surface and adjust its local transform to fit the prop.

```js
const release = visit.attach("rightHand", tool);
// When the visitor puts it down
release();
```

`sdk.attachmentPoints` lists the supported names. Each point holds one object. Attaching a replacement removes the old one. Calling an old release function again is harmless. Release a prop before moving it to a different point.

| Point | Placement |
| --- | --- |
| `rightHand`, `leftHand` | Center of the animated palm. Local +Y runs along a tool handle. The prop keeps its size on short arms. |
| `head` | Top of the base head mesh, before hats and accessories. |
| `mouth` | Approximate lower front of the head for effects. Custom faces may need a local offset. |
| `back` | Torso at the native sling height. The outward direction is local −Z. |

The next `step` positions the object using the final drawn pose, including personal movement. Props follow live body replacements and outfit changes. Head, mouth and back props disappear when the camera hides the head. Hands follow the visibility of their own arm. Read a prop’s world position after stepping with `prop.getWorldPosition(target)`.

The land owns the props, their resources and any interaction rules. Check for conflicts with equipment, such as a rifle occupying both hands. A prop grants no inventory item or attack. Detach props on a scene change if you reuse the same player. Disposing a visitor detaches every prop. Dispose of land-owned geometry, textures and materials when no longer needed.

## Carry appearance between scenes

Pass `appearance` to `open`. The optional fields are independent.

| Field | Source and behavior |
| --- | --- |
| `movements` | Validated format 1 or 2 idle, walk and run clips. The native crew owns eligibility and blending. `withDrawPoses` applies the joints only for drawing. |
| `pets` | An OBL pet collection. Its active entry takes precedence over account equipment. A null collection returns the choice to equipment. A collection with `active: null` explicitly removes the pet. |
| `away` | The selected pet is elsewhere. The host can set this from a positive pet trip. |
| `equipment` | Public `{selection,size,wardrobe}` with the hat's pinned item and version, and worn equipment. The published body's clothing remains part of its bake. |
| `outfit` | Optional Studio clothing slots for previewing a preset against a matching builder. OBL's fitting rules leave unsupported parts as authored. |

For a fresh SDK instance, mount the same validated body with `appearance: player.appearance`. The snapshot contains the active choices, omitting the outfit library and inactive pet sizes. Direct crossings keep the same player and camera. Use `player.updateAppearance(patch, sequence)` to update only the supplied fields. Use `await player.revise(bytes, sequence, expectedDigest, patch)` to replace the body and change selections together. Both paths share an increasing sequence, including updates with an unchanged body digest. Accepted changes reach the rig on the next step. `player.state.fitted` reports whether the requested pieces fit.

Only the checkout's matching builders can refit clothing or supply reviewed rig actions. Visitor JSON never installs code. The native aura and particle systems drive dust, flames, gills, sigils and veils. Three.js projects the final matrices, emission, gloss and opacity into each land's lights. Its shading and post-processing differ from OBL’s renderer.

## Shared scenery

For [shared interactions](BUILDERS.md#shared-interactions), use room pulses for brief effects like a bell and room switches for cooperative changes like lighting a tower. These are cosmetic actions. The room supplies no access to another player's equipment, progression or account.

## Server-managed duels

An operator can enable [friendly duels](BUILDERS.md#optional-duels) for a reviewed arena. The chamber handles consent and the room resolves attacks. The [self-hosting guide](BUILDERS.md#run-your-own-room-server) shows how to run the same room code with a builder's own accounts and WebSocket server.

The optional [verified handoff](BUILDERS.md#welcome-verified-obl-players) lets an independently operated room admit OBL players. See [adopting SDK changes](BUILDERS.md#adopt-future-sdk-changes) when updating a working land.

## Nearby voice

The [voice pilot](BUILDERS.md#proximity-voice) uses the same authenticated seats and positions for OBL-hosted and independently operated rooms. Players join and control their microphones in the chamber. The game frame receives no media or voice controls.

## Live updates in a hosted room

The local entry point is `await player.revise(bytes, sequence, expectedDigest)`. Local file selection supplies a sequence and computes the canonical digest. A room integration must supply the expected digest from the trusted publication service. The adapter rejects mismatched owners, handles, digests, invalid bakes and stale deliveries. OBL's `characterLive.hosted` stages the replacement and the crew applies it on its next update. The player keeps moving. A changed set of parts can rebuild the body on the same root. Pending work expires when the visitor leaves.

For a hosted land, the next step would be to reuse [OBL's publication flow](../../docs/character-repos.md) for each visible player.

1. OBL authenticates the player and authorizes the room. The room supplies the current public appearance on join and reconnect. It forwards changes only for occupants. Use an ordered revision that covers outfits, motion and pet selection even when the body digest stays the same.
2. The OBL client resolves and validates the public data, coalesces updates and shares cached assets by digest. Keep the last good look on transient load failure. On withdrawal or moderation, cancel pending work and switch to the approved fallback. Drop stale messages from a previous room or occupant.
3. Apply the destination's permissions to every revision. A new pet can appear immediately where allowed. Elsewhere keep the latest choice for the next compatible visit. Retain the local mallet until departure.
4. Enforce equipment, damage, inventory writes and ability limits in the room service. Scope land items to that room. Keep OBL credentials, private wardrobe data and global inventory authority out of builder code. Charge hosting usage to the builder, including the room traffic, with no player entry fee.

The [account pilot](BUILDERS.md#account-travel) uses the OBL Worker session to authorize the starting look. The host supplies its current equipment and forwards appearance changes it observes. The [shared room](BUILDERS.md#shared-rooms) delivers the roster, public appearance and compact motion samples up to 15 times per second. The SDK projects the island's remote bodies, equipped items and pet animation into the visitor's scene. Production capacity controls and billing are future work.

## Asset credits

The output includes the MIT license for the [pinned Three.js release](versions.mjs). See [renderer maintenance](../land-host/ROLLOUT.md#threejs-maintenance) for checks and upgrades. Breakwater uses [Poly Haven CC0 assets](https://polyhaven.com/en/license) including [Kloppenheim 06 Pure Sky](https://polyhaven.com/a/kloppenheim_06_puresky), [Coast Rocks 01](https://polyhaven.com/a/coast_rocks_01), [Coastal Cliff 01](https://polyhaven.com/a/coastal_cliff_01), [Weathered Planks](https://polyhaven.com/a/weathered_planks), [Seaside Rock](https://polyhaven.com/a/seaside_rock) and [Rust Coarse 01](https://polyhaven.com/a/rust_coarse_01).
