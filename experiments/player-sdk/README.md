# OBL player SDK experiment

This unofficial, offline prototype runs one Ooga in two Three.js scenes. It takes the pilot, controls, crew, pet movement, camera, character validator, body renewal, wardrobe, hat fitting, personal motions and auras from this checkout. It does not change OBL's production page, register a land or connect to a room.

## Try both lands

From the repository root with Node 22, npm, tar and curl available, run

```sh
node experiments/tidemark/build.mjs --coast
node experiments/tidemark/contract.mjs
python3 -m http.server 8159 --bind 127.0.0.1 --directory untracked/tidemark/play
```

[Start in Tidemark](http://127.0.0.1:8159/) or [start in Breakwater](http://127.0.0.1:8159/breakwater.html). Both pages are self-contained. Use **L** or the globe to change worlds during play. Click your name to set the current land's rules. The other land keeps its own choices until you reload. Try disabling pets, swapping your weapon for the bell mallet, entering, then pressing **L** twice. Both lands start with visitor gear, pets, jetpacks and character abilities enabled. **Return** opens the local gate. Escape closes it.

- Move with WASD, the arrow keys, both mouse buttons together, or the left stick. Run with left Shift. Space jumps, and a second press double jumps. On touch use the movement stick and the action button.
- Turn with Q/E or drag. R/F pitch the view when free. Scroll or pinch to change camera distance, or tap the perspective button. Press 0 to reset. X toggles combat. Hold right mouse to aim, tap right Shift to swap shoulders, and press Tab to free the mouse. Escape returns from pet control or releases the view.
- Press P to drive or ride a companion, Shift+P to drive it alone and P again to return. J puts on or removes the jetpack. Hold Space to fly and watch the fuel meter. Use the Ooga’s signature key or its matching button, such as B to extend or retract the apple’s legs.
- Use 1/2 for owned weapons, G or the weapon icon to switch, V to strike or fire, and F to bash with a rifle in combat. In combat use left mouse. Hold the weapon icon with a mouse or use Hit / Shoot on touch. R or the magazine button swaps magazines. Press Space by the bananas to reload. The demo lends a jetpack, one spare magazine and practice ammunition locally. Try **Walk to the bell** and hold the action button nearby. You can still ring it in an unarmed land.
- A standard gamepad uses OBL’s on-foot controls with the hub’s gorilla switch unbound. Left stick moves, right stick looks, A jumps, View toggles combat, triggers aim and fire, Y switches weapons and D-pad up toggles the jetpack. This offline build has no account, remapping panel, gorilla, game-specific actions or invitations.
- **Import Ooga** starts a new visitor. **Update look** installs a newer local character file for the current visitor. During play press U or drop one JSON file onto the canvas. When U is the signature key it always plays the signature. Use the drop or **Update look** for that visitor. The new body must have the same handle and owner. These files stay on the device. They confer no identity or account rights.
- Pass a path to a baked character as an additional build argument to change the embedded visitor. The default is the repository's w-s-bitcoin bake. The contract check uses this python fixture or accepts another revision of it as its first argument. The scene meter uses the backtick key.

The first build downloads the pinned Three.js archive and checks its SHA-512. The coast adds the Poly Haven assets listed in [the manifest](../tidemark/coast-assets.json), checked against their SHA-256 values. The two-land HTML is about 113 MiB per entry point. A fresh build without `--coast` makes a smaller Tidemark-only preview. Once Breakwater exists in the output directory, subsequent builds keep both entry points playable. Generated files and the cache stay under `untracked/tidemark`.

## Walk through the ₿IFRÖST directory

Build the portable OBL page first. The extra flag creates a separate unofficial chamber and a sandboxed visitor page under `untracked/tidemark/play`. Use the same local server as above.

```sh
npm run build
node experiments/tidemark/build.mjs --coast --bifrost
```

To use a local character repository, include the validated bake and `--profile` from the next section. The chamber needs a handle already in its OBL roster. Keep the generated pages local. The host and standalone previews contain the local profile data you supplied.

1. [Open ₿IFRÖST](http://127.0.0.1:8159/bifrost.html). Change view as usual. **OBL loadout** simulates an equipment change or a character publication. Start with the published look or pick a hat and a companion.
2. Open **Directory** or the chamber's Map. Select a destination to expand its description and actions under its name. Selecting another closes the first. The panel scrolls to keep the selected row in place. When it reaches the top, the row can move up by the remaining distance. Row and heading spacing stay fixed. Select the open row again to collapse it. This local Map lists Tidemark and Breakwater after Other lands and omits the duplicate EntropyLab site.
3. Try the three offline Oogas in the chamber. Tap **Pebble**, **Fern** or **Flint** on the map to open their **Players** row. Try **Track**, **Stop tracking** or **Turn to**. Tap your own icon to center the map at the same zoom. Your name heads **Players** and expands to show **Recenter**. Each tab keeps its own open row and scroll position until you close the map.
4. Visit either test land. Change **OBL loadout** during play and check the applied revision in the panel. **Land rules** can hide pets in one land. **L** switches directly between lands.
5. Change camera mode, use **Return to ₿IFRÖST**, then visit the other land. The host keeps the view, including zoom and shoulder side where applicable, and attempts to resume pet control where permitted. Each destination sets its own entrance and heading. Gorilla control stays behind. Reloading ends the demo session.

The fork’s shared full-screen map provides these interactions across OBL zones. Only the local ₿IFRÖST preview creates the three stationary mock players. They have no accounts, chat or voice and leave with the chamber.

The chamber owns the active look. Its local fixture uses OBL's equipment and character notifications. `watchOoga` waits for loaded equipment, sends the body once and on replacement, and publishes the current wearable slots, chosen pet, visibility and motion when they change. The visitor gets no outfit library, inactive pet sizes, account data or account write access. The host checks the sending window, accepts a single channel from its opaque sandbox and validates returned camera values. The two demo worlds share a paused visitor between visits.

A deployed version needs this host inside signed-in OBL, tied to the verified player and approved destination. The demo cannot read another site's account. Keep authentication and the subscriptions to `BL.equipment` and `BL.characterLive` in OBL. End the session on account change, withdrawal or loss of authorization. A digest checks the data against the host's copy. It cannot prove who owns it.

## Try a published look

Click your name, then **Appearance**. Select a saved outfit, change the hat and its size, choose a pet, or try a movement clip. **Original** restores the character’s own hat or companion. **No hat** and **No pet** explicitly remove them. **Sway (demo)** is an optional format 2 example. Tidewalker demonstrates a Studio shirt and pixie dust. Use **L** to switch lands with the same appearance. A land’s Pets switch never overwrites the visitor’s choice. The gate frames large pets separately for the portrait. In the world, the engine uses the selected size.

To include a local [standard 2 character repository](../../docs/character-repos.md) in the offline preview, run

```sh
node experiments/tidemark/build.mjs /path/to/character.json --coast --profile=/path/to/ooga-characters
```

The profile must list the embedded character in `ooga.json`. The builder reads only the declared movements for that handle, pet collection and outfit book. The generated HTML contains these files' choices. Keep personal previews local. A saved preset alone does not say which hat is equipped.

Use **Load JSON**, **Update look**, U or a drop to try a local change. The gate accepts a character, `movements/<handle>.json`, `pets/pets.json`, `wardrobe/outfits.json` or the public equipment fields `{selection,size,wardrobe}`. Loading a book adds choices without equipping one. Only the current visit changes. Reloading restores the embedded profile. No account is read or written.

## Host a player locally

[assemble.mjs](assemble.mjs) assembles the engine scripts in a private scope at build time and reads the hub's camera presets. The build also extracts the equipment buttons, their pointer handlers, the combat sight and cursor from the same checkout. The build emits `untracked/tidemark/ooga-three-1.mjs`. See [the demo host](../tidemark/game.js) and its [controls](../tidemark/index.html) for a complete example. The current pilot expects the move stick, pet return button, reticle and cursor elements from that page.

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

Independent lands receive the visitor’s Ooga. The hub’s gorilla selection stays in OBL. The SDK leaves T and the left bumper available to the land. Active pet control continues across a direct crossing when the destination allows pets. Entering a land without pets returns control to the Ooga. The pet follows again in a compatible land and P lets the player take control again.

The SDK registers its own shortcuts and polls the pad in `step`. Use `pause(true)` at the gate and `pause(false)` on return. `equipment: true` expects the demo’s button markup. The host supplies jetpack and spare ownership separately from land permission. Omit those options for a visitor with neither. A local reload source supplies `near(cave)`, `available(cave, rounds)` and `consume(cave, rounds)`. Without one the player can still swap an owned magazine.

Keep the terrain callbacks pointed at the active world. Call `resize(width, height)` when the viewport changes. Call `dispose()` when the visitor leaves for good. The SDK uses the engine's final head visibility and world transforms. Three.js supplies lighting and materials. Collision with scenery, game objectives, sound and HUD are land responsibilities. The contract compares a flat walkable surface with a direct run of OBL's pilot and crew. It does not exercise hub-specific occlusion, online play or every possible Ooga.

| Rule | During this visit |
| --- | --- |
| `jetpack: false` | End thrust and put away an equipped pack. Restore the pack on return without resetting fuel. |
| `abilities: false` | Disable the Ooga's signature action. Retract extended legs or power down and restore the selected form when allowed again. |
| `pets: false` | Release pet control and park the companion, even after a body update. |
| `weapons: "visitor"` | Restore the visitor's carried slot, ownership and ammunition. |
| `weapons: "none"` | Park both slots. Keep the land's noncombat interactions available. |
| `weapons: "local"` | Park both visitor slots and equip the trusted `primary` supplied by the land. [Example mallet](../tidemark/ooga-three.js) uses OBL's melee system. |

The rules are independent. Jetpacks and abilities are allowed unless explicitly disabled. For a hosted implementation the room must check equipment ownership, permissions, movement and ability effects. A signature is a built-in OBL action selected from validated traits. New behaviors need trusted SDK support. No visiting character can define a weapon, grant permission or install code through its JSON. The host and SDK share a JavaScript environment in this demo. A modified client can ignore local rules.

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

## Live updates in a hosted room

The local entry point is `await player.revise(bytes, sequence, expectedDigest)`. Local file selection supplies a sequence and computes the canonical digest. A room integration must supply the expected digest from the trusted publication service. The adapter rejects mismatched owners, handles, digests, invalid bakes and stale deliveries. OBL's `characterLive.hosted` stages the replacement and the crew applies it on its next update. The player keeps moving. A changed set of parts can rebuild the body on the same root. Pending work expires when the visitor leaves.

For a hosted land such as The Bitcoin Block, the next step would be to reuse [OBL's publication flow](../../docs/character-repos.md) for each visible player.

1. OBL authenticates the player and authorizes the room. The room supplies the current public appearance on join and reconnect. It forwards changes only for occupants. Use an ordered revision that covers outfits, motion and pet selection even when the body digest stays the same.
2. The OBL client resolves and validates the public data, coalesces updates and shares cached assets by digest. Keep the last good look on transient load failure. On withdrawal or moderation, cancel pending work and switch to the approved fallback. Drop stale messages from a previous room or occupant.
3. Apply the destination's permissions to every revision. A new pet can appear immediately where allowed. Elsewhere keep the latest choice for the next compatible visit. Retain the local mallet until departure.
4. Enforce equipment, damage, inventory writes and ability limits in the room service. Scope land items to that room. Keep OBL credentials, private wardrobe data and global inventory authority out of builder code. Charge hosting usage to the builder, including the room traffic, with no player entry fee.

The prototype exercises local body and appearance revisions. Automatic publication delivery, authenticated equipment, remote players, server enforcement, voice and billing are future work.

## Asset credits

Three.js 0.180.0 includes its MIT license in the output. Breakwater uses [Poly Haven CC0 assets](https://polyhaven.com/en/license) including [Kloppenheim 06 Pure Sky](https://polyhaven.com/a/kloppenheim_06_puresky), [Coast Rocks 01](https://polyhaven.com/a/coast_rocks_01), [Coastal Cliff 01](https://polyhaven.com/a/coastal_cliff_01), [Weathered Planks](https://polyhaven.com/a/weathered_planks), [Seaside Rock](https://polyhaven.com/a/seaside_rock) and [Rust Coarse 01](https://polyhaven.com/a/rust_coarse_01).
