# LAND_NAME

This is an unofficial Three.js land. Everything the installer needs is in `ooga/connected/`.

From the folder where you ran the starter, run `LAND_COMMAND LAND_ID` to reopen this land. If you gave a path, use that path in place of `LAND_ID`. Open the printed loopback URL. Use the button or Enter to walk to the beacon, then again to light it. Change the sky or beacon color in `game.js`, save and refresh. Ctrl+C stops the preview.

- `game.js` creates the world and connects the SDK. Start with the action, the spawn point or the land rules.
- `body.html` contains your canvas, labels and the shared controls marker.
- `style.css` styles the land and fits the HUD to the available space.
- `land.json` describes the package. Replace `your-handle` with the repository owner and check the repository name before requesting a review.

The preview uses the SDK's Guest Ooga. It needs no sign-in, live server or account data. The installer supplies the pinned Three.js runtime. Leave out extra scripts and network calls. See the [builder guide](https://github.com/w-s-bitcoin/oogaboogaland/blob/codex/three-land/experiments/player-sdk/BUILDERS.md) to try your land through ₿IFRÖST or add optional features. Publishing is separate.
