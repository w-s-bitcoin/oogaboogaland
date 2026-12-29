# Connect a Three.js land to ₿IFRÖST

This is an unofficial, single-player pilot on [the personal fork](https://github.com/w-s-bitcoin/oogaboogaland/tree/codex/three-land). [Breakwater](../breakwater/README.md) is the only bundled land. A builder can try a second entry locally without changing OBL source or pushing to either repository.

**For The Bitcoin Block**, keep the [existing site](https://bitbybitbullish.github.io/bitcoin-bull-hood/ooga/) and [Map proposal](https://github.com/OogaBoogaX/oogaboogaland/pull/2021) working independently. Try the connected build in a separate folder in the builder's checkout. Keep the same listing ID so an installed version replaces the corresponding link in this pilot. Nothing here adds The Bitcoin Block to the shared directory.

## Use the SDK in an existing project

From this fork's root with Node 22, run `node experiments/player-sdk/build.mjs`. The output under `untracked/player-sdk/` contains `ooga-three-1.mjs`, `ooga-controls.html` and `ooga-controls.css`. Supply your own Three.js instance. Breakwater uses 0.180.0. The SDK-only build needs no coast assets or package installation.

For a standalone game, include the control fragment and stylesheet, import `createOogaSDK` and open a local validated bake as in the [player reference](README.md#host-a-player-locally). For a connected visit, the installer below includes Three.js, the SDK and the controls. It can use your existing world functions. It does not load your live website in an iframe.

## Make a connected build

Place four files in a new folder such as `ooga/connected/`. The builder reads only regular files with these names. All four are local inputs. No package scripts run.

### 1. Describe the destination in `land.json`

Use the ID, name and repository from your listing. Describe the actual connected experience. For example, The Bitcoin Block could use

```json
{
  "protocol": 1,
  "id": "bitcoin-bull-hood",
  "name": "The Bitcoin Block",
  "description": "Walk the block as your Ooga and ring the exchange bell.",
  "repository": "BitByBitBullish/bitcoin-bull-hood"
}
```

These five fields are required. IDs use lower-case letters, digits and single internal hyphens. The `world-` prefix is reserved. The host rejects duplicate IDs, extra fields and unsupported protocols. Keep your ordinary HTTPS listing and its status in the separate [cave connection record](../../docs/cave-connections.md). The pilot ignores URL parameters and remote manifests when selecting releases.

### 2. Give the player a canvas in `body.html`

```html
<canvas id="view" tabindex="0" aria-label="The Bitcoin Block"></canvas>
<!-- OOGA -->
```

The marker includes the native reticle, cursor, pet return button, movement stick and jump button. Use it once. Breakwater uses custom HUD markup with separate `<!-- AIM -->` and `<!-- EQUIPMENT -->` markers instead. Keep the top right free for the host's return control. Put all scripts and styles in their own files.

### 3. Size the viewport in `style.css`

```css
body { margin: 0; overflow: hidden; background: #18242d; }
#view { display: block; touch-action: none; }
```

### 4. Connect the world in `game.js`

This file is a classic script. The installer already provides `THREE`, `createOogaSDK` and `connectOogaLand`. Include your own scene construction and terrain functions in the same file. In this example `block` represents the existing world. Its `spawn` is a walkable `{x,z}`, `groundAt` returns floor height in metres, and `canMove` checks the old and new feet against streets, buildings and boundaries. Use one renderer and one animation loop.

```js
function attachVisitor(block) {
  const canvas = document.getElementById("view");
  const renderer = new THREE.WebGLRenderer({canvas, antialias:true});
  const camera = new THREE.PerspectiveCamera();
  const sdk = createOogaSDK(THREE);
  let width, height, player, frame, last;
  function draw(now) {
    const dt = last ? Math.min((now - last) / 1000, 0.07) : 1 / 60;
    last = now;
    player.step(dt);
    block.update(dt, player.cave.root.position);
    player.applyCamera(camera);
    renderer.render(block.scene, camera);
    frame = requestAnimationFrame(draw);
  }
  return connectOogaLand({
    resize(w, h) {
      width = w;
      height = h;
      camera.aspect = w / h;
      renderer.setSize(w, h);
      player?.resize(w, h);
    },
    open(bytes, look) {
      player = sdk.open(bytes, {
        ...look, canvas, width, height, jump:document.getElementById("jump"),
        spawn:block.spawn,
        groundAt:(x,z) => block.groundAt(x,z),
        walkable:(x0,z0,x,z) => block.canMove(x0,z0,x,z),
        rules:{pets:true, weapons:"none", jetpack:false, abilities:false}
      });
      block.scene.add(player.pose);
      return player;
    },
    start() {
      canvas.focus();
      frame = requestAnimationFrame(draw);
    },
    dispose() {
      cancelAnimationFrame(frame);
      block.dispose();
      renderer.dispose();
    }
  });
}

// Call attachVisitor(block) once after the world is ready.
```

For [the current Bitcoin Block source](https://github.com/BitByBitBullish/bitcoin-bull-hood/tree/20c17b1c9bc65141603dd8e928c30a690ab1cc78/ooga), reuse the street scene and interactions from `hood3d.js`. Separate its gold bull, character input and follow camera from scene construction. In a connected visit, read interaction distances from the Ooga’s feet. Keep the gold bull for ordinary site visits. Use packaged local data for the pilot’s block displays and leave external feeds and account features out. Preserve desktop and touch access to the bell without requiring a weapon.

`open` must synchronously return the SDK player. Pass the supplied appearance and expected digest through unchanged. The SDK applies the entry view and allowed pet control, processes ordered look changes, then disposes the player on departure. Optional `changed(player)` refreshes land UI after a revision. A land exit can call the returned object's `leave()`. OBL provides its own exit even if a land fails to respond.

## Try the listing locally

Use the [Breakwater prerequisites](../breakwater/README.md#play-the-example). Point `--land` at your reviewed four-file folder.

```sh
npm run build
node experiments/breakwater/build.mjs --bifrost --land=../bitcoin-bull-hood/ooga/connected
python3 -m http.server 8159 --bind 127.0.0.1 --directory untracked/breakwater/play
```

Open [₿IFRÖST](http://127.0.0.1:8159/) and use **Menu → Map → Places → Independent lands**. Confirm both entries appear once, the correct source opens, and each visit returns to the same chamber. Try both camera modes and an allowed pet. Check a closed rule stays closed after an appearance update. Rebuild without `--land` to remove the listing. The host reads only the new catalog, even if an older artifact remains on disk.

## Review and release

- The [installer](release.mjs) checks metadata and syntax, then builds a content-addressed local page. Its fixed launcher decodes the game only in an opaque sandbox. The policy pins script and style hashes and blocks external connections, child frames, forms and workers. Avoid dynamic imports, remote assets and inline event handlers. Package assets as data or use the [Breakwater build](../breakwater/build.mjs) as the reviewed asset pipeline.
- The [host](land-host.js) accepts one channel from the active frame. The visitor receives a public character bake, its digest, the active look, camera preferences, viewport and a local weapon selection hint. No sign-in token, account record, private outfit collection, voice or inventory write access crosses. The returned camera is validated. The chamber releases the subscription, port and frame on departure.
- Review the exact release, source, resources, data use, controls and exit before installing it. Hashes identify bytes. They cannot establish authorship or prevent a game consuming excessive CPU or GPU. This local pilot has no public upload service. Production needs separate origin isolation, release approval and revocation, authenticated authorization and resource limits.
- A shared OBL [Map listing](../../docs/cave-connections.md) requires maintainer approval and release review. It currently gives a site an ordinary link. Sharing an Ooga with a hosted land needs a separate decision. Multiplayer, voice, authoritative equipment and builder billing still need backend work.
