# LAND_NAME

This is an unofficial Three.js land. Everything the installer needs is in `ooga/connected/`.

From the folder where you ran the starter, run `LAND_COMMAND LAND_ID` to reopen this land. If you gave a path, use that path in place of `LAND_ID`. Open the printed loopback URL. Use the button or Enter to walk to the beacon, then again to light it. Change the sky or beacon color in `game.js`, save and refresh. Ctrl+C stops the preview.

- `game.js` creates the world and connects the SDK. Start with the action, the spawn point or the land rules.
- `body.html` contains your canvas, labels and the shared controls marker.
- `style.css` styles the land and fits the HUD to the available space.
- `land.json` describes the package. Replace `your-handle` with the repository owner and check the repository name before requesting a review.

## Try two players

With Node 22.13+ and Deno 2, run `LAND_COMMAND LAND_ID --multiplayer`. Open both player links and choose **Join shared room**. Walk to the beacon and light it in one tab. Watch it light up in the other. Flash it or rejoin while the other player stays. The first light lasts until the room empties. A flash only reaches current players. After changing the game, refresh both tabs.

The host signs in two disposable test accounts on this machine. **Visit solo** skips the room and **Play as Guest** skips authentication. No GitHub or live OBL connection is needed. The game receives a local arrival and public room events. Leave account handling, network calls and the pinned Three.js runtime to the host.

Set `"multiplayer": true` in `land.json` to request a hosted room. See the [builder guide](https://github.com/w-s-bitcoin/oogaboogaland/blob/codex/three-land/experiments/player-sdk/BUILDERS.md) for ₿IFRÖST and optional features. Publishing is separate.
