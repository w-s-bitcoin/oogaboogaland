# Hosted land operations

This private Worker runs once per land and environment. It coordinates the [existing service controls](../land-host/OPERATIONS.md), billing reports, alerts and encrypted checkpoints. The land continues to enforce its own limits when the operator is unavailable. Core retains the URL, sign-in, voice links, menus and routing. The pilot only uses local fixtures.

For a shared multiplayer change, use the [local backend release operator](BACKEND.md). It checks the existing client and game settings before replacing any service.

## Build and rehearse

Use Node 22 with the repository's installed Worker tools. Run from the checkout root.

```sh
node experiments/land-ops/build.mjs breakwater local untracked/ops-breakwater
node experiments/land-ops/build.mjs valhodl local untracked/ops-valhodl
node experiments/land-ops/build.mjs dsb local untracked/ops-dsb
node --test experiments/land-ops/operations.test.mjs experiments/native-lands/isolation.test.mjs
```

Each build requires a fresh output directory. It writes configuration and an entry module. It never provisions, uploads or switches traffic. Keep the checkout fixed through compilation. For the full package test set `BREAKWATER_HOST` to an offline preview containing `games/releases.json`. Otherwise the rehearsal uses a tiny fixture. All sockets, accounts, game stores, queues, secrets and buckets in the rehearsal are disposable.

Each capacity sample fills one service and attempts another admission. Breakwater sends poses and synthetic voice, Valhodl sends positions and DSB sends rescue zone messages. Diagnostics report elapsed time, received messages, outgoing payload bytes and drops. The short samples exclude WebGL, signing in, real radio, sustained load and shared voice services. Compare the results with longer staging runs before setting hosting limits.

## Access and installation

Use `staging` or `production` only for a separately approved installation. Provision a private archive bucket, journal namespace and independent secret for every land and environment. Provision the environment's alert queue and connect a trusted consumer. Disable public access, previews and routes. The default HTTP handler always returns 404.

Use [optional Core](../native-lands/core.js) with `LAND_OPS_STAGE` set to that environment. Install the reviewed [service bindings](../land-host/OPERATIONS.md#provisioning). The generated bindings to Core carry a fixed land and stage in their properties. Both must match each request. A native checkpoint additionally requires the matching storage cutover. Grant these bindings only to the operator. Never give a land, its owner or the browser the operator secret, a game namespace for another service, or access to the journal or archives.

Use [named service bindings](https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/rpc/) from an authenticated operator tool. Grant only the necessary roles and retain caller identity in the trusted tool's audit log. Each operation targets that binding's single land.

| Entrypoint | Private call | Intended caller |
| --- | --- | --- |
| `LandObserver` | `report()` | Monitoring and operator tools |
| `LandManager` | `change({ ...ref, action, ...fields })` | Incident response |
| `LandMeter` | `record(reading)` | Trusted cost collector |
| `LandRecovery` | `backup(ref)` and `verify({ ...ref, id, digest })` | Backup operator |

Read `status` from the observer, then copy its `stage`, `land`, `release` and `revision` into `ref`. A missing release means the service could not be reached. Use the [action table](../land-host/OPERATIONS.md#operator-actions). A control edit changes the revision. If the result is unconfirmed, read status before retrying. A stop or withdrawal persists across a billing rollover. Raising a budget alone never overrides one.

## Alerts and spending

A minute timer checks availability, routing, overload, full rooms, denials, errors, dropped packets, budget pressure and backup failures. Changes in that set, including recoveries, go to the private queue. Deduplicate by event `id`. The journal retains the last 64 events and at most 64 pending notices. Watch `monitor.at` and queue delivery independently so a failed operator cannot go silent. A failed delivery stays pending for the next tick. Reports omit player data.

Set `action: "monthly"` with a partial `limits` object. Use nonnegative integers for `requests`, `joins`, `assetBytes`, `messages`, `wireBytes` and `spentMicros` (millionths of a US dollar). Each configured ceiling warns at 80%. Reaching a request, asset or join ceiling refuses the affected new traffic. Exceeding a socket allowance or reaching the spending ceiling ends gameplay. The shorter service rate limits still apply. Socket credits are reserved in chunks. A restart forfeits unused credit and can therefore bring a cutoff forward. A UTC month boundary resets usage. Limits remain installed.

New operator configurations select `SPENDING=global` for services without a grant or a specific spending cap. The private report identifies this as `spending: "global"`. The Cloudflare account owner manages those limits separately. The operator neither reads nor enforces an account-wide bill. It still checks each land's traffic, capacity, availability, backups and emergency controls.

A saved spending cap or a builder review takes precedence. A missing policy with no cap still raises `spend-unconfigured`. Once a cap is configured, a missing reading or one older than 15 minutes closes new admissions and package requests. Existing sessions can continue while this meter is stale. A current reading reopens eligible traffic. A report cannot lower recorded spending, change a policy revision or move a measurement timestamp backwards.

[Enrolled external lands](../land-host/ONBOARDING.md) also require a fresh builder hosting grant. The operator can tighten its ceiling with a lower monthly limit. Expired hosting stops active sessions as well. A meter reading alone cannot renew an expired grant.

In the collector, call [reading](meter.mjs) with fresh status and `{ stage, land, month, measuredAt, usage }`. Use UTC `YYYY-MM`, UTC epoch milliseconds at measurement and complete cumulative per-land counters in the shape of [zeroUsage](../../scripts/phase-budget.mjs). Submit the returned aggregate to `LandMeter.record`. Keep the collector outside the builders' repositories. Include storage, media, operator traffic and other shared costs only once. Check allocation and rates against [OBL's cost model](../../docs/island-costs.md). The rehearsal supplies synthetic readings. It never reads a real bill.

The `busyMonthObjectUsd` diagnostic projects one continuously awake game object and the sampled receive rate across 720 hours, using OBL's conservative block rounding without shared credits. It excludes every other charge. Never infer hosting margins from it. Reserve headroom for reporting lag and costs incurred while traffic is refused. The per-land cutoff is separate from [Cloudflare account limits](https://developers.cloudflare.com/workers/platform/pricing/). Keep the shared account's controls and billing alerts under separate review.

## Backup and recovery

Install `BACKUP_KEYS` through the operator's secret store. Its JSON contains `active` (a key identifier) and `keys` (identifiers mapped to independent base64-encoded 32-byte keys). Use a fresh key per land and environment. During rotation keep the previous key available until its last receipt expires. Never put key material into a build, queue, repository or command argument.

Every 15 minutes, and on release changes, the operator encrypts the release and control policy with AES-GCM, a fresh IV and the receipt bound to the ciphertext. It writes a unique private object and verifies it before recording the receipt. Up to four additional manual archives can coexist. Keep a bucket lifecycle rule as a backstop for orphaned objects. Expired receipts are rejected even before cleanup.

- Breakwater stores policy and release identity for 24 hours. Keep the immutable reviewed package separately. Rooms, movement, calls and duels are ephemeral.
- Valhodl includes committed game rows with ship owners. Each archive expires within an hour of the underlying save. Normal ship expiry and reconnect deadlines still apply.
- DSB includes the committed rescue world and its private ownership records for up to 24 hours. A successful account erasure changes the generation. Verification rejects earlier generations and the next successful sweep deletes them. A storage handoff also changes the generation.

Use the backup's full `id` and `digest` with a fresh target reference for verification. Verification uses the routed service to check the current generation, restores a detached game with the actual decoder and returns aggregate counts and policy. It never replaces a running world or reactivates a revoked release. A missing service, incompatible world or interrupted deletion requires investigation. The same native limits apply to ownership count and archive size, including the policy envelope. Keep a separate recovery plan for total loss of the service or journal. Reconcile later writes and account erasures before any live restoration or [storage handoff](../native-lands/STATE.md).

## Before live use

Approve archive access and retention. Provision and test the operator identities, billing collector, notification destination, lifecycle rules and key recovery. Check a missed timer, lost reply, failed delivery, account deletion, rollback and restore drill in staging. Verify full visits, signed-in and guest roles, voice links and exit behavior. Decide the commercial caps from measured account costs and sustained traffic. This pilot changes no live configuration.
