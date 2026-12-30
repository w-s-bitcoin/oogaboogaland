# Back up and move a native world

Use this offline pilot to move one game's saved state between Core and its private land Worker. The [operator](migration.mjs) controls both stores. The [host](state.js) persists its phase beside the game. No player-facing route accepts a transfer command. The existing land URLs, account database and voice service stay with OBL.

## Rehearse locally

Use Node 22 and the checkout's installed Worker tools. Run from the OBL root with generated Worker data available. The [lab](state-lab.mjs) uses Wrangler's local Miniflare runtime, its own SQLite-backed Durable Objects and synthetic players. Each command restarts the runtime. It cannot select a deployed namespace.

Run the full rehearsal with `node --test experiments/native-lands/state.test.mjs`. To step through it by hand, use a new label and set `land=valhodl` or `land=dsb`.

```sh
land=valhodl
label=pilot-01
native_world() {
  node experiments/native-lands/state-lab.mjs "$land" "$label" "$@"
}

native_world core seed
native_world core inspect
native_world core drain
native_world core status
native_world core backup
```

Keep the full `digest` from the backup as the operator receipt. The example below reads it from the frozen source. If the backup command failed, rerun it and confirm success before proceeding. `core` names the source throughout the move.

```sh
digest=$(native_world core status | node -p 'JSON.parse(require("node:fs").readFileSync(0, "utf8")).core.digest')
native_world core restore "$digest"
native_world core verify "$digest"
native_world core commit "$digest"
native_world land inspect
native_world core recover "$digest"
```

Here `commit` completes the local storage handoff. It does not run Git or change site routing. `recover` reads the saved archive into a new, isolated directory and restarts that copy to check the game. It cannot overwrite the active world. The result includes the recovery directory and aggregate counts.

## Interruption and recovery

Run one operator at a time. Use `status` before resuming a command after any interruption.

| State | Action |
| --- | --- |
| Source draining | New arrivals get 503. Wait until existing players, pending lookups and ShipWars finish. Use `core cancel` to reopen early. |
| Source frozen | Repeat `core backup` to finish writing or confirming the same file. To keep only the backup, use `core cancel "$digest"`. |
| Target prepared | Both hosts refuse play. Verify the game, owner count and digest. Cancel discards only this prepared copy and reopens the source. |
| Target sealed | Finish with `core commit "$digest"`. Cancellation is closed. The operator verifies the target before retiring the source and clearing its game and owner rows in a transaction. |
| Source retired, target sealed | Repeat the same commit. The source stays closed. Only the matching target can open. |
| Target open | After any new writes, reverse direction with a **fresh** transfer. Use `land drain`, `land backup`, then `land restore`, `land verify` and `land commit` with the new digest. |

The destination must have no existing world or ownership rows. Each later move must descend from the last completed one. An incomplete archive, a different world, a prior generation, incompatible data, a changed checksum or an oversized snapshot stops the move. When the source is frozen or a copy is prepared, the backup stays available across restarts. Preserve both deployments and the archive until recovery has been verified.

## What survives

- **Valhodl** carries the Keep's saved ship rows and sea raiders. The ordinary restart clock applies, including the 30-second owner reconnect grace for ships and the hour of retention for unused boats. A long pause can expire ships. Gun seats, transient enemies on land and active ShipWars play are outside the checkpoint. Wait for a match to finish. Keep progression and the ShipWars leaderboard remain in OBL's database.
- **DSB Land** carries the rescue simulation, route revision, strays, piles and private account rows together. A paused host asks Core to retry erasure. Once active, the existing account removal path must reach the new owner. Any move back includes intervening erasures. Never use an old archive to undo a deletion. Studio permissions, playback and radio timing remain in OBL.

## Before a live move

The lab keeps private, unencrypted test archives under `untracked/native-lands/rehearsals/<land>/<label>/backups/`. Keep this tree out of static assets and Git. Each file uses owner-only permissions and a SHA-256 checksum. Keep the trusted checksum separately. The pilot handles up to 512 ownership rows and a 2 MiB archive per move. Measure actual sizes and transaction duration first. Larger worlds need a reviewed paged transfer.

Only the optional native hosts expose the private transfer RPC. The lab enables it with a shared `NATIVE_TRANSFER` scope. No staging or production configuration enables it. The [operator Worker](../land-ops/README.md) separately encrypts periodic checkpoints of the routed native service and verifies them in a detached game instance. It has no authority to retire a source or open a target. Keep plaintext rehearsal archives confined to synthetic data.

A live move still needs a restricted migration operator, reviewed handling of later writes and erasures, and a staged cutover with both releases pinned. Check the previous and new game clients, signed-in roles, saves and deletion. Keep the migration-aware hosts installed while either store is parked.

Coordinate the [routing flags](README.md#game-state-is-a-separate-cutover) with activation. Deploying a land service alone never reroutes a game. A reversed deployment must use the current game state. Restoring an older archive to an isolated location allows inspection, but reopening it for real players requires reconciliation of later writes and account deletions.
