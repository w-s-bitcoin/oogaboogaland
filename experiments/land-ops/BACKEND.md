# Rehearse a shared multiplayer release

The [local operator](backend.mjs) tests a reviewed backend patch with Breakwater, Valhodl, DSB Land and a fresh project built from the standalone starter. It uses workerd, local SQLite, temporary player accounts and loopback rooms. It can compile private staging packages. It never uploads or switches cloud traffic. Keep the fixture accounts and the operator store off public servers.

The release checks cover three ways to run multiplayer.

| Path | What runs where |
| --- | --- |
| Breakwater and hosted starter | Each managed service runs the island's movement directory, ownership and placement code in its own namespaces. Its coordinator owns room membership, voice and duel rules. The invited Breakwater route shares the SDK roster with two temporary seats and Core-controlled looks. |
| Valhodl and DSB Land | The existing island connection carries movement across [linked zones](../../docs/movement-ownership.md). Private GameHost services own the Keep and rescue simulations, saves and rules. Neither game starts a second movement network. |
| Standalone starter | The builder can run the ordinary room independently. The same installed client can negotiate a larger roster and batched movement with the hosted service. |

Change shared movement logic once. The operator fingerprints the island transport and runs cross-home visibility, re-entry and motion checks on every candidate. It replaces only services whose compiled files changed. Core's own deployment remains separate. A shared resource-control patch can affect all three services. Self-hosted operators choose when to upgrade.

## Prepare

Use Node 22, the existing Worker tools, current generated Worker data and a fixed reviewed checkout. Start with a [local Breakwater SDK snapshot](../land-host/ROLLOUT.md#local-breakwater-rehearsal). The SDK status command prints its directory. Set `snapshot` to that directory and `revision` to the full reviewed commit. The commit is an operator-supplied reference. The manifest pins the actual compiled bytes separately.

```sh
npm run build:worker-data
npm run land:pack
npm run land:check
node experiments/land-host/rollout.mjs status experiments/land-host/breakwater.local.json
tool=experiments/land-ops/backend.mjs
node "$tool" prepare 1.0.0 "$revision" "$snapshot" "$snapshot/state.json"
```

Use an independent, increasing backend version. A local one-off build can supply its matching approved preview catalog array in place of the snapshot record. For that format use the SDK checkout that generated it. The operator requires a loopback host and a matching managed Breakwater file with voice, duels and a pinned combat profile.

Preparation compiles each service and compares it with the active files. It checks shared island and room contracts plus the affected native games. Breakwater always participates. Each selected service runs the previous, candidate and previous builds in sequence against one temporary store. Two players connect and shut down cleanly. The checks exercise current data, later writes and rollback. On first installation, the candidate also acts as the previous reader. A gameplay, client, configuration, migration or protocol change requires a separate coordinated release.

The release gate installs the packed starter offline in an empty project. Two clients must exchange movement in an ordinary room. The same client then fills the hosted room past the first split. Every player must receive the other players' positions across two socket homes and two movement owners. The release records the archive, installed client, Worker digests and placement in `checks.starter`. This temporary project never joins the list of deployed lands.

Review the returned `affected`, `tested`, `from`, `checks` and `services` records. Preparation leaves active versions alone. A successful version cannot be reused. An interrupted or failed attempt has no authority to advance a land.

## Promote and recover

Set `id` to the approved manifest digest. Use one operator at a time. A command starts the selected local Workers, saves its decision and stops its processes on exit. The test keeps the services open together through the same operator API.

```sh
node "$tool" rollout "$id"
node "$tool" status
```

If Breakwater changed, the first rollout activates it alone. Run `rollout` again to advance eligible native services. Each promotion requests a fresh reading through Core. The pilot must be routed, healthy, admitting players and below the [operator warning thresholds](README.md#alerts-and-spending). A held or occupied service keeps its current release. Run the same command again after players leave.

With global spending controls, a receipt records the health check time, player count and `spending: "global"`. No `observe` command is needed. The local operator cannot confirm the account's Cloudflare settings or estimate its bill.

To exercise a per-land cap in a separate local rehearsal, copy the active Breakwater digest to `pilot`. The following synthetic reading represents 100 of 1,000 microdollars. The first reading establishes the fixture ceiling. Later readings cannot raise it.

```sh
node "$tool" observe "$pilot" 1000 100 "$(node -p 'Date.now()')"
node "$tool" rollout "$id"
node "$tool" status
```

Where a grant or cap applies, the reading must cover the active backend and be at most 15 minutes old. A warning pauses the rollout while existing players continue under the service's normal limits. Each native receipt records the observation that allowed the switch.

The second rollout advances eligible lands in order, checking Breakwater again before each change. A partial rollout resumes from the current receipts. Use `advance "$id"` for one eligible native land or `promote valhodl "$id"` and `promote dsb "$id"` for individual control. A changed baseline requires fresh checks.

Use the affected land's **current** digest from status for a hold, resume or rollback. A release hold lets existing gameplay continue. A hold on Breakwater pauses further promotions for that release.

```sh
node "$tool" hold dsb "$active"
node "$tool" resume dsb "$active"
node "$tool" rollback dsb "$active"
```

Rollback restores that land's last compatible backend on the same game data. A rejected version stays blocked. Use a higher checked version for a fix. A code rollback cannot undo a storage migration. See [state recovery](../native-lands/STATE.md) for that operation.

Keep `untracked/backend-releases/local` private. It holds the compiled files, version index, independent active receipts, history and local runtime storage. If a process was interrupted, confirm the operator and workerd have stopped and inspect current receipts before clearing a leftover lock.

## Build a staging plan

After local verification, pass the currently active backend digest for the selected service. Breakwater needs the matching reviewed HTTPS account build. The native services need accepted stable owner pins. Keep the source tree and generated data fixed. Each command uses Wrangler's dry run and writes a private service, monitoring Worker, bindings, migration list and content digests under the local store.

```sh
node "$tool" staging-plan breakwater "$breakwaterId" "$accountBuild"
node "$tool" staging-plan valhodl "$valhodlId"
node "$tool" staging-plan dsb "$dsbId"
```

The hosted Breakwater package must match the loopback game byte for byte after accounting for the embedded parent origin. The native clients must match the rehearsed scene manifests. Review the plan before provisioning. It grants no authority to deploy and cannot replace a provider receipt. The tests use disposable owner records and reserved example origins.

## Repeat locally

```sh
BREAKWATER_HOST="$snapshot" BREAKWATER_CATALOG="$snapshot/state.json" \
  node --test experiments/land-ops/backend.test.mjs
```

Set both environment variables to test the installed package. Omit both for a small local fixture. The test builds an isolated copy of the trusted code and changes a status field to identify the running Worker. It also exercises a managed-only change and checks that the native services keep their release.

To include the parallel service checks, run the following command separately. It covers game admission at capacity, outages, handoffs, reconnections, emergency stops, backups and native release reversal. For these checks the normal preview package serves as an asset. The lab supplies the chamber connections, so the run does not exercise the browser HUD.

```sh
BREAKWATER_HOST="$snapshot" BREAKWATER_RECOVERY=1 node --test --test-concurrency=1 \
  experiments/native-lands/isolation.test.mjs experiments/native-lands/deploy.test.mjs \
  experiments/native-lands/release.test.mjs experiments/native-lands/state.test.mjs \
  experiments/land-ops/operations.test.mjs experiments/land-host/rollout.test.mjs \
  experiments/land-host/broadcast.test.mjs
```

Live rollout still needs provider deployment approval, verified source provenance, staged traffic, sustained health and spend measurements and an observation period. The local checks cannot estimate live capacity or cost.
