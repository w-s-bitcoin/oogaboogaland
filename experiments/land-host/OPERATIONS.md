# Operating a hosted land

The personal fork builds one service per land. OBL retains control of the gateway, account decisions, chat and deployments. No command below publishes a package or changes a live environment.

| Service | Storage and admission | Release identity |
| --- | --- | --- |
| Breakwater | Dedicated R2 bucket and ManagedRoom, with a bounded session check back to Core | SHA-256 of the exact installed HTML |
| Valhodl | Private scene assets and the Keep game object with its existing records interface | Native manifest version |
| DSB Land | Private scene assets and the rescue game object with its existing admission interface | Native manifest version |

## Provisioning

Managed account catalogs with reviewed land packages use the [builder approval and metering procedure](ONBOARDING.md). Their services start closed until the operator applies the matching monthly grant. Unreviewed local developer previews use the separate loopback travel path.

For Valhodl and DSB Land follow the [native deployment](../native-lands/DEPLOY.md) and [state transfer](../native-lands/STATE.md) guides. Keep the stable namespaces and venue names. The operator report's `routed` field indicates whether Core has selected that game binding. The original game still owns play before cutover.

For Breakwater, start with a fresh reviewed account build and generate a service outside the served directories. Use a fresh output path each time.

```sh
node experiments/land-host/managed.mjs untracked/breakwater/isolated/accounts breakwater local untracked/managed-breakwater
```

The output contains Worker source, a Wrangler configuration and a receipt. The `staging` and `production` build modes require matching HTTPS origins and a managed entry in the reviewed catalog. Keep the approved operator checkout fixed during compilation.

Install Core with both session entrypoints first. The invited visit retains `LandSessions`. The generated managed service binds `LAND_SESSIONS` to `ManagedLandSessions` with the environment, land, package digest and review ID fixed by the operator. Core checks these against the active catalog during admission and refresh. The native wrapper exports both entrypoints. Drain an older managed service before switching its binding and keep its matching Core configuration for rollback.

Bind the receipt's Durable Object reference on Core. Use an operator-controlled bucket per land and environment. The object key is the exact file name. Upload with a SHA-256 checksum and verify the size and checksum against the receipt. Only the package service can serve the frame. Never expose a bucket URL or a static fallback that bypasses this service.

Use the generated catalog for the same release on Core. A missing binding or stale digest denies admission. A self-hosted room keeps its builder's endpoint and identity flow. The static preview and legacy shared room lack these controls.

## Distributed movement in Breakwater

The optional `partitioned-v1` backend is local only. Build into a fresh private output directory. Use an installed host containing `games/releases.json` and the exact Breakwater file.

```sh
host=untracked/breakwater/isolated/accounts
node experiments/land-host/managed.mjs "$host" breakwater local untracked/distributed-breakwater partitioned-v1
BREAKWATER_HOST="$host" node --test --test-concurrency=1 --test-name-pattern='Breakwater refuses|Breakwater shared movement|breakwater private operations' experiments/native-lands/isolation.test.mjs
```

The rehearsal generates its own temporary service, compiles it offline and uses loopback WebSockets with synthetic accounts and audio. Without `BREAKWATER_HOST` the test uses a tiny fixture. The private test wrapper can request a live transfer. No transfer endpoint is exposed to players.

The managed gateway retains admission, roster, emergency controls, voice and duels. It forwards the latest movement for each authenticated seat to one of two private owners. Only acknowledged poses feed peers, voice distance and combat. Each owner checks the connection, generation, sequence, lease and coordinate envelope. This does not validate a builder's terrain or movement speed. A transfer changes the writer while keeping the same player connection. A lost lease closes the affected seat. No fallback starts a second writer.

This profile keeps a single socket gateway and the original seat limit. For automatic scaling use the elastic profile below.

## Automatic scaling per land

Reviewed, managed multiplayer releases default to `elastic-v1` with the existing eight-seat ceiling. The operator can set an explicit maximum of 1 through 32 players. Above eight, additional socket homes and movement owners open as occupancy rises. Each service has its own namespaces and admission limits. Drain an existing service before changing profiles. A change of profile requires its own reviewed deployment and storage migrations.

An unreviewed local preview or a release without multiplayer still defaults to `room-v1`. Pass `room-v1` explicitly for a compatible older chamber. The separate invited Breakwater visit keeps two seats and Core-supplied appearances. Self-hosted endpoints and native games keep their own limits.

For staging or production builds, `elastic-v1` requires the reviewed HTTPS account catalog, an OBL-managed multiplayer entry, a pinned source commit and the matching chamber roster capability. Regenerate older catalogs with the current chamber before switching profiles. The crowd stress profile stays on loopback. Use the [staging plan](../land-ops/BACKEND.md#build-a-staging-plan) to verify the service and its monitoring Worker together. Building these artifacts never provisions infrastructure or changes existing traffic.

```sh
node experiments/land-host/managed.mjs "$host" breakwater local untracked/elastic-breakwater elastic-v1 32
BREAKWATER_HOST="$host" node --test --test-concurrency=1 --test-name-pattern='elastic Breakwater' experiments/native-lands/isolation.test.mjs
node --test experiments/land-host/elastic.test.mjs
```

The roster, flags, duel engine, voice permissions, rate limits and monthly budget belong to one land coordinator. All players in that land see the same world. Each socket home is a private Durable Object that holds player connections. One private link carries each shared update to each affected home, which sends it only to the selected connections. The coordinator meters the full recipient traffic before grouping messages. Additional homes never multiply a land's allowance. Losing a link disconnects that home's players and they must obtain new grants. A coordinator restart requires everyone in that land to reconnect.

Scaling follows verified occupancy. Each pool starts empty. The first connection opens a home and a movement owner. A new player opens another when every active object in that pool has at least six seats and the configured pool has room. With a 32-seat build the pools grow at 1, 7, 13 and 19 players. After that they use their remaining headroom up to eight players apiece. A smaller build has fewer available objects. The operator can lower the admission limit independently using `limits`. Approaching a budget cap still pauses or stops admissions.

Empty homes retire immediately. Connections on partially occupied homes stay put. When two movement owners fit comfortably together for two renewal checks, the directory can transfer their writers onto one owner. Movement resumes on the same sockets. Use the private status report's `scaling.homes`, `scaling.owners` and `scaling.maximum` for current occupied homes, distinct live writers' owners and the per-pool ceiling. The limit in `limits.seats` still governs total admission.

The local test uses the installed Breakwater package, real loopback WebSockets, fixture accounts and synthetic voice. It includes a separate three-seat service, full and denied admission, cross-home traffic, a drain, scale-in, regrowth and shutdown. A separate chamber check exercises the highest voice slot. No builder code changes or new routing are required for games that accept the larger roster.

This is a local trial. CPU, network and provider cost thresholds have not been calibrated. One coordinator still processes room traffic, and a dense crowd still increases recipient traffic. Before any wider rollout, measure sustained frame delivery, voice, owner RPC and storage costs under both ordinary load and recovery. The existing gateway counters alone cannot price the service. See the [backend promotion plan](ROLLOUT.md#one-multiplayer-implementation-independent-releases).

### Recovering a shared room

The chamber requests fresh admission on each retry. It spreads the first retry over 0.5 to 2 seconds and increases the delay on repeated failures. A rate limit or service outage reported during the grant request imposes a ten-second minimum. Five retries exhaust the budget. A connection that stays joined for twenty seconds earns a fresh budget. Leaving cancels pending work. Replacement, refusal of access and operator shutdown end retries.

The elastic coordinator groups arrivals for up to 50 ms and sends the roster before cached appearances and poses. A failed home or movement writer loses its affected seats. Survivors keep their connections. Returning players receive new seat IDs and publish their current appearance and position. They choose whether to rejoin voice, start a new stream or accept another duel.

The coordinator saves the shared switch mask with the installed release digest and a one-minute expiry. Switch changes and the existing lease alarm refresh it. A normal last departure or emergency stop clears it. Only that release can recover it. The checkpoint contains no player records, poses, voice, pulses or match data.

Run the failure rehearsal against the installed loopback host. The fixture controls exist only in the test wrapper.

```sh
BREAKWATER_HOST="$host" BREAKWATER_RECOVERY=1 node --test --test-concurrency=1 --test-name-pattern='Breakwater recovery' experiments/native-lands/isolation.test.mjs
```

The first run uses 32 chamber clients with synthetic admissions. It cuts one home, interrupts one writer, then cuts every home and restarts the service on the same local storage. The second run uses 128 synthetic WebSockets on the separate `crowd-local` backend with the chamber's first retry delay. Both verify the installed package, fresh seats, resumed movement, shared switches, budget counters and cleanup after shutdown. The printed times measure local recovery and include the retry delays. Neither run measures rendering or live account service capacity.

### Movement in a crowd

The account chamber can opt into [batched movement](ROLLOUT.md#compatibility-for-the-elastic-pilot) when the managed Worker offers it. The coordinator groups absolute positions over a short window. Each recipient has one view across all movement owners. The closest players get the highest rate. Crowds inside the near radius share a bounded set of full-rate positions. Movement farther away is sampled less often. A duel opponent takes priority even across a distance boundary.

Only confirmed movement enters this view. The server still checks combat and voice range on every confirmed pose. A slower view retains the latest pending position and delivers it even if the sender stops. Leaving clears that seat's pending data before reuse. Each outgoing batch fits the chamber's packet limit and spends the recipient's wire allowance. Older chambers receive the original update stream.

### Rehearse larger crowds in Breakwater

Use the same installed host on loopback. Run the load generator alone so other tests do not compete for CPU.

```sh
BREAKWATER_HOST="$host" BREAKWATER_CROWD=1 node --test --test-concurrency=1 --test-name-pattern='Breakwater crowd' experiments/native-lands/isolation.test.mjs
```

Each size starts a fresh service, checks the installed package digest, admits synthetic players over WebSockets and refuses one extra connection. The baseline uses the ordinary elastic build. Larger groups use `crowd-local`, a backend rehearsal with its own roster handshake. The normal chamber cannot join it. The builder refuses this profile outside local builds or without a loopback chamber. No game scripts or browser renderers run in this test.

Joins and voice opt-ins are paced separately. The same players move far apart and then gather on the pier. Each twelve-second sample targets 20 poses per second per player and two simultaneous talkers sending 40 ms synthetic frames. A pair challenges, accepts, swings and yields on the pier. The run checks shared state, distant silence, recipient identities, occupancy and clean shutdown.

Compare `sent` at the clients, `submitted` at the movement queue, `replaced` while waiting for a writer, and `confirmed` when positions are ready to broadcast. `receivedHz` is the average rate each peer receives from each sender. `gap95` measures the 95th percentile time between updates from the same peer in milliseconds. A low transit time for delivered frames can conceal long gaps.

The load generator opts into batches. Compare `neighborHz` for adjacent players with `oppositeHz` between the first and last players. That pair is far apart in the spread run and dueling in the pier run. Both counters measure poses inside batches. `batches` counts actual WebSocket messages carrying movement. Distance sampling deliberately lowers the all-peer average. Use the queue and confirmation counters to distinguish it from lost inputs.

Read each `CROWD` diagnostic even when the contract passes. `hz` is the offered per-player rate. `deliveryPct` counts pose deliveries against all other players for each submitted pose. The latency percentiles in milliseconds and `minPeers` sample the first, middle and last clients. `audioPct` measures nearby deliveries against every eligible listener. `hit` records whether the opponent received a damage update. `wireMiBs` uses metered recipient bytes per second of offered load. `drops` counts budget refusals, so coalesced poses or a slow generator can reduce delivery with zero drops. The same machine runs the clients and services. These short samples cannot establish a production capacity or cost.

## Operator actions

Use the [private operator Worker](../land-ops/README.md) for each land and environment. Only that Worker receives Core's scoped bindings. An operator tool can receive a read-only binding and, separately, management access to the same land. There is no public control URL. Keep all these bindings and credentials out of owner repositories, client code and land services.

```js
const { status } = await env.OBSERVER.report();
const { stage, land, release, revision } = status;
const result = await env.MANAGER.change({ stage, land, release, revision, action: "drain" });
```

Read a fresh report before each edit. A stale revision, wrong release or mismatched land rejects the command. If a write loses its response, read back the mode and revision before acting again.

| Action | Effect |
| --- | --- |
| `limits` | Supply a partial `limits` object with nonnegative whole numbers. Drain before lowering capacity below current use. |
| `monthly` | Supply partial month-to-date ceilings in `limits`. The [meter and alert guide](../land-ops/README.md) covers freshness, enforcement and rollover. |
| `drain` | Deny new admissions and package requests while active sockets and their health checks continue. |
| `stop` | Deny access and end gameplay sockets. The chamber and native clients also check for withdrawal during the visit. Saves and transfer ownership stay in place. |
| `resume` | Open a non-revoked release. Existing consumption and overload cooldown still apply. |
| `revoke` | Supply `version` for the digest to withdraw. Withdrawing the current version stops the land. To reopen, install a different approved version, inspect it, then resume. |

The service keeps revocations across restarts and guarded rollbacks. Never restore an older service that predates these controls. Each venue holds up to 64 blocked digests. Migrate the policy before the list fills. A whole-service outage makes the operator report unreachable. Keep traffic off the unavailable service until it is healthy and its policy has been checked. A hard stop cannot recall bytes a browser already downloaded.

## Starting limits

These technical defaults need measurement on staging before selecting a paid plan.

| Per service | Breakwater | Valhodl | DSB Land |
| --- | ---: | ---: | ---: |
| Gameplay sockets | 8 | 40 | 64 |
| Nearby voice seats | 8 | 40 | 64 |
| Admission attempts per minute | 48 | 240 | 384 |
| Asset and visit requests per minute | 600 | 600 | 600 |
| Asset bytes per minute | 512 MiB | 512 MiB | 512 MiB |
| Incoming messages per second | 640 | 3,200 | 5,120 |
| Outgoing socket payload per second | 2 MiB | 10 MiB | 16 MiB |
| Configured Worker CPU time per invocation | 50 ms | 50 ms | 50 ms |

The private limits keys are `seats`, `joins`, `requests`, `assetBytes`, `messages` and `wireBytes`. Breakwater also accepts `voice`. Native nearby voice stays with Core. After cutover, Core's `VALHODL_VOICE_SEATS` and `DSB_VOICE_SEATS` lower the respective limits per Core room. Mutual links, DSB Studio permissions and Ooga Chat stay under their existing policies. Native service reports give `null` for voice occupancy.

A saturated room rejects new seats. A depleted rate budget or three consecutive service errors pause admissions for ten seconds. A depleted minute budget must also roll over. The service reports aggregate denials, drops and errors for the current instance. Check the last overload reason and cooldown alongside the current usage window. Health probes are separate from admission. Active visits check on arrival and every eight seconds while responsive. A withdrawal ends the visit at the next check. Other transport failures require two consecutive misses. Leaving cancels the check.

The counters cover this service's payloads. They exclude transport overhead, already cached content, Core traffic, provider account quotas and shared media costs. Keep a separate provider spending policy and monitor those services. Native scripts still execute as trusted OBL code. Use the sandboxed frame for third-party code.

## Local rehearsal

Use Node 22 with the repository's installed Worker tools. The tests compile offline, create disposable SQLite and R2 stores, and use synthetic accounts on loopback. Point `BREAKWATER_HOST` to a built preview directory containing `games/releases.json` to exercise the full local file. Omitting it uses a small offline frame.

```sh
BREAKWATER_HOST=untracked/breakwater/isolated/live-test node --test experiments/land-ops/operations.test.mjs experiments/native-lands/isolation.test.mjs
node --test experiments/native-lands/{release,state,deploy}.test.mjs worker/test/{land-travel,voice-links,game-host}.test.mjs
node experiments/land-host/contract.mjs
```

The rehearsal uses two players in each land. Valhodl and DSB Land use the shared game client, which sends its first heartbeat on open. This lets a player who has never moved complete the close handshake in local workerd. On `stop`, both native clients must receive the offline notice and close cleanly with code `4013` while the other lands stay connected. Both players must be able to rejoin after `resume`.

Before live activation, check real provider CPU and billing metrics, routing, bucket access, monitoring alerts, operator access, full rooms and return travel. Verify a withdrawal in each land with signed-in players and a guest, including a suspended tab. Confirm that menus, mutual links and Studio permissions still work. Test a recovery with the previous guarded release and its existing storage.
