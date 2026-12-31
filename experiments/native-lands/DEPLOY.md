# Release one OBL-hosted native land

Use `valhodl` for Rules Without Rulers and `dsb` for Yellow. OBL operates the site and the private Workers. A routine release replaces one land's assets and game code. It leaves Core, the other land, account data, site navigation and the existing game storage in place.

## First installation

Finish [owner onboarding and Core bindings](README.md#onboard-a-source-owner) first. The registry must contain the exact personal repository and numeric IDs. Both installations need the read-only Lands App on the selected repo. Keep the App key on the intake machine. Owners need no OBL or Cloudflare credentials.

Review the first import against the existing client. Establish the private land services, gateway and game bindings in staging, then rehearse [moving each game](STATE.md). Deploying code never sets a storage cutover flag. Before enabling production, check signed-in entry, menus, voice, Studio roles, saves, leaving the land and failure recovery. Keep those manual acceptance checks separate from the offline checks here.

## From a tag to an approved release

1. The owner pushes a stable tag such as `v1.2.3`. The workflow exported to the owner's repo packages the tagged commit and publishes its release. Keep release tags immutable. For manual publication, package from a clean tagged checkout with `node package.mjs <full-commit-sha>` and attach `obl-native.json.gz`.
2. Run the intake command below on a trusted machine. It checks the latest stable release for each land independently. A manual scan uses `scan` in place of `watch`. An optional final argument selects a single land.
3. Inspect the returned review directory. It includes `PR.md`, `review.json` and a patch tree. The importer checks installation access, ownership, tag, commit, asset digest, tagged file contents and changed JavaScript syntax. The first client and game service must match OBL. A blocked repository leaves the other intake running.
4. Compare the recorded base with the trusted checkout. If it has moved, scan again. Review the client, simulation, old-client compatibility and changes to shared rules. Bring only the approved patch and pin into the OBL review process. Native code executes with OBL privileges. The intake process never executes it, posts a PR or activates a build.

```sh
node experiments/native-lands/intake.mjs watch
```

For one operator watching both native repos and the invited managed builders, run `npm run land:releases -- staging watch` instead. The stage selects the managed builder ledger. Native reviews always use the trusted checkout and owner pins. Run a single watcher per review directory. The manual command `npm run land:releases -- staging scan valhodl` checks one owner.

The watcher polls every five minutes until stopped. It requires `OBL_LANDS_APP_ID` and `OBL_LANDS_KEY_FILE`. Run it from the current reviewed checkout. Repeated scans return the same pending review. A newer release that changes shared progression, Studio definitions or rescue contracts requires a coordinated rollout.

## Deploy an approved pin

Use Node 22, the installed Worker dependencies and a frozen, reviewed OBL checkout with generated Worker data. Run from the repository root. Choose one environment and use the full approved `source` digest from the reviewed pin. The default check builds and exercises the candidate without switching the active service.

```sh
land=valhodl
stage=local
tool=experiments/native-lands/deploy.mjs
source_id=$(node -p "require('./experiments/native-lands/pins/$land.json').source")
node "$tool" deploy "$land" "$stage" "$source_id"
node "$tool" deploy "$land" "$stage" "$source_id" --apply
node "$tool" status "$land" "$stage"
```

The command validates the pin, freezes the compiled Worker, hashes its configuration and assets, checks the scene through Core's gateway and tries a populated save through the previous, new and previous Workers. It also runs Wrangler's upload command in dry-run mode. Existing visits can finish fetching the previous pair of scene files. A fresh visit selects one version. A repeated deployment of the same pin leaves the active version alone.

With `local`, run `node experiments/native-lands/serve.mjs` for the loopback asset gateway. It follows each active receipt independently. Example manifest URLs are [Valhodl](http://127.0.0.1:8214/api/native-lands/valhodl/current.json) and [DSB](http://127.0.0.1:8214/api/native-lands/dsb/current.json). Use the [native preview](README.md#try-it-locally) for the full page.

For authorized cloud deployments, `staging` and `production` each require a separate operator invocation with `--apply`, `CLOUDFLARE_ACCOUNT_ID` and a scoped `CLOUDFLARE_API_TOKEN`. Keep the operator store on durable private storage. Production checks the matching staging receipt, tag, commit, source, scene version and compiled code. Check staging with players before approving production. Only the specified land Worker is deployed. Record the approved OBL revision and returned provider version. Confirm the manifest and game after promotion. The isolated lab uses synthetic accounts and does not test real provider bindings.

## Roll back one service

Read `active` from `status`. Pass that exact artifact ID as the guard for rollback. An authorized operator adds `--apply` after checking the result.

```sh
node "$tool" rollback "$land" "$stage" "$active"
```

The previous frozen Worker reads the current game records. A rollback never rewinds a world or restores an erased account. For an incompatible save format, stop and coordinate a [state migration](STATE.md). The failed tag stays on hold until a newer approved release arrives.

Use one operator store and one writer per environment and land. The store under `untracked/native-lands/deployments/<stage>/<land>/` contains immutable artifacts, history and an atomically replaced active receipt. Keep these outside public assets. If a provider call was interrupted, compare `pending.json`, history, the provider's current deployment and the live manifest before reconciling the receipt. Remove an abandoned lock only after confirming no operator is running. A pending provider result blocks further deployment.

## Offline acceptance

```sh
node --test experiments/native-lands/deploy.test.mjs experiments/native-lands/release.test.mjs experiments/land-host/onboarding.test.mjs
```

The test creates temporary owner exports, simulates the read-only GitHub App and OBL review, and starts separate local Workers with real SQLite storage. It changes both the scene and server in each land, verifies the other stays running, changes saved state and rolls code back. It also checks altered releases, stale pins, mixed checkout files, shared changes, pending uploads and promotion without staging. No owner's repo or live Worker is touched.
