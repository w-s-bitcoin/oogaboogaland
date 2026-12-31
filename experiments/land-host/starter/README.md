# LAND_NAME

This is an unofficial Three.js land. Everything the installer needs is in `ooga/connected/`.

From the folder where you ran the starter, run `LAND_COMMAND LAND_ID` to reopen this land. If you gave a path, use that path in place of `LAND_ID`. Open the printed loopback URL. Use the button or Enter to walk to the beacon, then again to light it. Change the sky or beacon color in `game.js`, save and refresh. Ctrl+C stops the preview.

- `game.js` creates the world and connects the SDK. Start with the action, the spawn point or the land rules.
- `body.html` contains your canvas, labels and the shared controls marker.
- `style.css` styles the land and fits the HUD to the available space.
- `land.json` describes the package. Replace `your-handle` with the repository owner and check the repository name before requesting a review.

## Submit a release

For an invited builder, install the read-only **OBL Lands** App on just your land repository. Set the exact repository in `land.json`, commit your work and build from that clean commit. Run this beside the starter archive with your full land commit SHA and a new tag.

```sh
LAND_COMMAND LAND_ID --release=v1.0.0 --commit="$SOURCE_COMMIT" --out=./LAND_ID-v1
```

This only writes files. When ready, attach `obl-land.json.gz` to the GitHub release at that tag and send `submission.json` to the operator. A reviewer checks the source and approves each requested feature. A new tag always needs another review. Players and listeners join free. OBL-managed hosting is a builder subscription. Local previews and self-hosting do not require that subscription.

## Try two players

With Node 22.13+ and Deno 2, run `LAND_COMMAND LAND_ID --multiplayer`. Open both player links and choose **Join shared room**. Walk to the beacon and light it in one tab. Watch it light up in the other. Flash it or rejoin while the other player stays. The first light lasts until the room empties. A flash only reaches current players. After changing the game, refresh both tabs.

The host signs in two disposable test accounts on this machine. **Visit solo** skips the room and **Play as Guest** skips authentication. No GitHub or live OBL connection is needed. The game receives a local arrival and public room events. Leave account handling, network calls and the pinned Three.js runtime to the host.

## Stream to the second player

Run `LAND_COMMAND LAND_ID --stream` with Node 22.13+ and Deno 2. Keep both windows visible in the same browser profile. From Ember's shared visit use **Open Tide’s window** and join the room there. In Ember's Ooga Chat panel choose a title and **Go Live**. In Tide's window press **Watch gameplay**. Walk Ember to the beacon to compare the two views.

**Pause gameplay** or hiding Ember's page removes the picture. **Resume** restores it for anyone still watching. **Stop** ends gameplay while the shared room stays open. This preview uses local chat accounts and WebRTC. It never publishes to a public chat. The example has no game audio. Nearby voice, menus and the desktop are excluded.

If the land already exists, set `"multiplayer": true` and `"gameplayBroadcast": true` in `land.json`. Check the `gameplayPublic` callback in `game.js` before sharing. Only return true when the entire canvas is public. Keep private views off that canvas and return false while loading or pausing. Omit `--stream` to disable the local preview. Live OBL hosting requires a separate review.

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

## Optional release workflow

Set `repository` in `ooga/connected/land.json` to your exact GitHub `owner/repository`. From the parent directory run `LAND_COMMAND LAND_ID --release-workflow`. Review and commit both generated files under `.github` together with the connected package. Pushing a stable tag such as `v1.0.0` publishes a release in your repository. Each new version needs a new tag. An invited land still needs operator approval before it can be staged.

See the [builder guide](https://github.com/w-s-bitcoin/oogaboogaland/blob/codex/three-land/experiments/player-sdk/BUILDERS.md) for ₿IFRÖST and hosted rooms. Publishing is separate.
