# Back up and move a native world

Use this offline pilot to move one game's saved state between Core and its private land Worker. The [operator](migration.mjs) controls both stores. The [host](state.js) persists its phase beside the game. No player-facing route accepts a transfer command. The existing land URLs, account database and voice service stay with OBL.

## Rehearse locally

Use Node 22 and the checkout's installed Worker tools. Run from the OBL root with generated Worker data available. The [lab](state-lab.mjs) uses Wrangler's local Miniflare runtime, its own SQLite-backed Durable Objects and synthetic players. Each command restarts the runtime. It cannot select a deployed namespace.

Run the filesystem and private Worker rehearsals with `node --test experiments/native-lands/state.test.mjs experiments/native-lands/move.test.mjs`. To step through the filesystem rehearsal by hand, use a new label and set `land=valhodl` or `land=dsb`.

```sh
land=valhodl
label=pilot-01
native_world() {
  node experiments/native-lands/state-lab.mjs "$land" "$label" "$@"
}

native_world core seed
native_world core inspect
native_world core measure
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

## Private migration operator

The [plan generator](move-plan.mjs) reads a reviewed, frozen native artifact. Use the artifact ID from the selected service's deployment receipt and the full reviewed Core commit. The command writes local files in a new directory. It cannot deploy services or change routes.

```sh
node experiments/native-lands/move-plan.mjs valhodl local "$ARTIFACT_ID" "$CORE_COMMIT" core untracked/valhodl-move
```

The plan binds a temporary [operator](move-operator.js) to [Core's private storage entrypoint](move-stores.js). Its default HTTP handler returns 404. Keep the operator separate from the game, routine monitoring, account services and public routes. The authenticated operations caller gets only the named `NativeMigration` binding in `settings.json`. Supply the temporary Core and land settings only to their corresponding installations. The Core SHA is an operator pin. Confirm the deployed revision independently. Core verifies the environment, configured direction, service binding and native release on every exchange.

Use a private R2 bucket per land and environment, a short lifecycle for orphaned ciphertext, and a dedicated `BACKUP_KEYS` secret in the [operator keyring format](../land-ops/README.md). Never put the key in the plan. The journal keeps one receipt through restarts. The temporary encrypted copy is removed on completion or cancellation. Keep a separate verified recovery backup under the existing retention and erasure rules.

Call `MOVE.command({ ...permit, action, digest })` from the approved private caller, using the exact fields in `vars.MOVE` from the generated configuration. Never pass a snapshot or a storage name. Only aggregate counts, phases and digests return to the caller.

1. Run `status` and `measure` before draining. The byte count covers the stored rows. The archive adds metadata and the final checkpoint may change. Check the destination is empty and the source has a valid save.
2. Run `drain`, wait for `busy` to clear, then `backup`. Keep the returned digest and use it for `restore`, `verify` and `commit`. Confirm the new owner count and checksum before committing. Before sealing, use `cancel` to reopen the source. Once sealed, resume with the same digest, even if the temporary archive expires.
3. Confirm the old store is retired and the new store open with that digest. The previous route refuses play until the approved routing change. Only now set the one land's cutover value for a forward move, or remove it for a reverse move. Verify saves, entry and pending account deletion through Core. Remove the temporary bindings, key access and settings. Keep both hosts migration-aware so the retired store stays closed.
4. To switch back after any new writes, generate a fresh plan with `land` as the source, and transfer a fresh checkpoint. A release rollback alone never selects the other store.

## Before a live move

The lab keeps private, unencrypted test archives under `untracked/native-lands/rehearsals/<land>/<label>/backups/`. Keep this tree out of static assets and Git. Each file uses owner-only permissions and a SHA-256 checksum. Keep the trusted checksum separately. The pilot handles up to 512 ownership rows and a 2 MiB archive per move. Measure actual sizes and transaction duration first. Larger worlds need a reviewed paged transfer.

Only the optional native hosts expose the private transfer RPC. The lab enables it with a shared `NATIVE_TRANSFER` scope. No staging or production configuration enables it. The [operator Worker](../land-ops/README.md) separately encrypts periodic checkpoints of the routed native service and verifies them in a detached game instance. It has no authority to retire a source or open a target. Keep plaintext rehearsal archives confined to synthetic data.

A live move still needs approved provisioning of the private caller, journal, bucket and secrets, real size measurements and a staged cutover with both releases pinned. Check the previous and new game clients, signed-in roles, saves and deletion. Keep the migration-aware hosts installed while either store is parked.

Coordinate the [routing flags](README.md#game-state-is-a-separate-cutover) with activation. Deploying a land service alone never reroutes a game. A reversed deployment must use the current game state. Restoring an older archive to an isolated location allows inspection, but reopening it for real players requires reconciliation of later writes and account deletions.
