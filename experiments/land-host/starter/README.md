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

## Talk and duel

Run `LAND_COMMAND LAND_ID --voice --duels` to enable both features. Either flag starts multiplayer. Repeat the flags when reopening the preview. The starter only writes the corresponding declarations when it creates a new land. For an existing land, add the fields you want to `land.json` and adapt the game's `duelChanged` callback to equip weapons during matches.

```json
{
  "multiplayer": true,
  "proximityVoice": true,
  "duelArena": {"name":"Beacon Meadow","x":[-4,4],"z":[-1,6.5],"floor":0}
}
```

Choose **Join voice** to listen. **Turn mic on** enables speaking. Anyone participating within 12 metres can hear you. Select the other Ooga or their name to mute them or adjust volume. To try both tabs without microphone access or feedback, replace `--voice` with `--voice-test`. Choose **Send tone** in each tab, check that each receives the other frequency and walk apart until both show **Silent**.

Near spawn, select the other Ooga and choose **Duel**. Once they accept, stay inside the gold boundary. Tap **V** in rhythm for a three-hit combo and use **1** and **2** to switch weapons. The server checks attacks and scores the match. **Yield** ends it early. Outside a match the meadow stays peaceful.

See the [builder guide](https://github.com/w-s-bitcoin/oogaboogaland/blob/codex/three-land/experiments/player-sdk/BUILDERS.md) for ₿IFRÖST and hosted rooms. Publishing is separate.
