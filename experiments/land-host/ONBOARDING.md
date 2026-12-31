# Invite and host an independent builder

**Unofficial pilot.** [Build a land](../player-sdk/BUILDERS.md#publish-a-pilot-package) without an OBL checkout. Builders own the repository and the tag. OBL owns the installation check, review, chamber catalog, account data, bill and operating controls.

The starter can make a submission offline. Neither a tag nor an App installation grants a listing or hosting. Public App availability, public starter distribution and real collections are separate launch decisions. The live App must allow other accounts to install it before an outside builder can use the hosted flow. Keep the invitation list even then. Only a trusted operator may run the desk or supply its files other than `submission.json`.

## Rehearse the whole flow

Run from the SDK checkout with Node 22.13+, npm, Deno 2, the existing Worker tools and a complete local Breakwater project. The pack command checks the pinned Three.js release against public metadata. The onboarding tests use local GitHub responses, disposable D1 and SQLite data, simulated settlements, two WebSocket clients and silent voice frames.

```sh
npm run build
npm run land:pack
npm run land:check
node --test experiments/land-host/onboarding.test.mjs worker/test/land-travel.test.mjs
BREAKWATER_PROJECT=untracked/breakwater/shell-build node --test --test-concurrency=1 experiments/land-host/builders.test.mjs experiments/land-host/rollout.test.mjs
```

Omit `BREAKWATER_PROJECT` to run only the newly created land and shared contracts. The path must contain `ooga/connected/land.json`. The test packages that directory without changing it. Review records made in local mode cannot enter account builds. The isolated Worker fixture installs them on loopback only.

After reviewing the results, pass the SHA-256 printed by the successful pack to the local release command.

```sh
node experiments/land-host/stage-starter.mjs "$TESTED_SHA256"
```

It freezes the archive and checksum in `untracked/land-starter/releases/v<starterVersion>/`. Reusing a version with different bytes fails. For a separately approved public release, attach those two files to the versioned release, verify the digest from an independent trusted copy and give builders the [offline install instructions](../player-sdk/BUILDERS.md#create-a-playable-land). Keep any App credentials, builder records and review directories off the release.

## Invite and review

1. Confirm the intended owner and available land ID. Follow the [App setup](README.md#onboard-a-builder-with-obl-lands). Use only the public personal land repository and read-only contents and metadata. Independently verify the numeric IDs before recording them. Store `land`, `repository`, `ownerId`, `repositoryId` and `installationId` in an operator-owned invitation JSON file. The name is the exact `owner/repository` from GitHub.
2. Select the environment explicitly. The ledger is private to that environment under `untracked/land-reviews/`. Use a private operator machine and a dedicated directory outside web roots. The operator commands below contact GitHub using the App. For offline testing use the rehearsal above.
3. For the [optional owner workflow](../player-sdk/BUILDERS.md#automatic-stable-releases) or a custom build publishing the same asset, scan for the latest stable tag. Use `watch` instead of `scan` to repeat every five minutes. Omit the final land ID to check every active invitation and both [native owners](../native-lands/DEPLOY.md). A repository with only prereleases reports `no stable release`. Unconfigured or failed checks are reported separately.

```sh
desk=experiments/land-host/builders.mjs
node "$desk" staging enroll invitation.json
npm run land:releases -- staging scan sunspire
node "$desk" staging status sunspire
```

   For a prerelease or a specific tag, inspect the builder's submission file and run `node "$desk" staging submit submission.json` in place of the scan. Each operation uses the App to fetch the package. The scanner checks the enrolled installation, tagged commit, asset digest, SDK compatibility, combat revision and syntax. A repeated scan of a known tag verifies the identity without downloading the same asset again. A changed tag or asset blocks the scan. A queued release has no hosting grants.

4. Read the receipt under the returned review ID. Compare the assets, licenses and code against the tagged source. A digest alone cannot prove how the artifact was produced. [Preview the isolated release](README.md#review-a-release). Verify the route, account visibility, safe capture surface, map, exits and requested interactions. No submitted build script runs on the operator machine.
5. Run one decision. Approve only the features you reviewed. For example, omit `stream` to withhold Ooga Chat capture. A rejected release needs a fresh tag. Approval rechecks GitHub after the human review. Production requires a stable release and its own decision.

```sh
node "$desk" staging approve "$REVIEW_ID" rooms voice duels shell stream
# Use this instead if review fails
node "$desk" staging reject "$REVIEW_ID"
```

Use the same stage in the [account registry](ROLLOUT.md#register-a-land). Use the full review ID to pin one release, or `"reviewId": "approved"` to follow reviewed updates. The staging process takes the grants from the ledger. Build the [matching service](OPERATIONS.md#provisioning) and [private operator](../land-ops/README.md). Verify the catalog and receipt before routing any traffic. A newly built service for an enrolled land starts closed. Self-hosted room owners use the [identity handoff](../player-sdk/BUILDERS.md#welcome-verified-obl-players) separately.

## Activate and renew hosting

Players and listeners pay nothing. A hosting builder pays once per land per UTC calendar month. The pilot uses 1,900 US cents for the first paid month and 2,900 thereafter. It has no proration or overages. Review the treatment of late-month starts before taking real payments.

The desk records operator-confirmed settlements. It performs no collection. After independently verifying settlement, prepare a private receipt with `land`, `month` in YYYY-MM form, `cents`, a unique opaque `reference` and `reserveMicros`. Only the reference hash enters SQLite. No card, bank or player data belongs in the receipt. Reserve at least 20% in the pilot and enough for provider reporting lag, processing and unallocated costs. A reserve of 4,000,000 millionths of a dollar leaves $15 of a $19 payment. A reserve of 6,000,000 leaves $23 of $29.

```sh
node "$desk" staging payment settlement.json
node "$desk" staging hosting status.json catalog.json counters.json
```

Take `status.json` from the **status field** of the private `LandObserver.report()` response. Use the exact installed account catalog and [trusted cumulative counters](../land-ops/README.md) for that land, stage and month. Pass the resulting command unchanged to the corresponding private `LandManager.change()`. Re-read the report for confirmation. Repeat from fresh status and measurements well before 15 minutes have elapsed. For production this needs a private scheduled collector, the settlement feed and a trusted manager caller. Never put a management endpoint or the App key in the starter.

A hosting command checks the approved repository installation, review, grants, destination, settlement and installed digest. The Worker checks its own review, digest, revision, UTC period and cumulative spending. It rejects old commands. The grant expires at the earlier of the end of the month and 15 minutes after measurement. At the cost ceiling or expiry the Worker refuses assets and joins and disconnects players on the next packet or room alarm. A separate lower monthly limit still applies. Renewing hosting cannot undo an emergency stop.

Account equipment comes from Core on admission and on the existing session checks. The room replaces claimed hat, size, wardrobe and pet visibility before broadcasting a profile and sends changes to peers. The game retains its own action and cosmetic rules. The local and self-hosted preview protocols do not grant authoritative OBL inventory.

## Withdraw a release

Stop renewals first. Use `revoke` for a specific release or `suspend` for the whole builder registration. Use a fresh status from the corresponding running deployment.

```sh
node "$desk" staging revoke "$REVIEW_ID"
# Or suspend the registration
node "$desk" staging suspend sunspire
node "$desk" staging withdrawal status.json
```

Apply the withdrawal result through `LandManager.change()` immediately. The local ledger alone cannot close a remote socket. Verify the stop and zero players, remove the registry entry and publish the updated directory through the normal reviewed process. A revoked digest stays blocked. A replacement installation needs separate operator review. If the manager is unavailable, the running grant still expires. App suspension or uninstall prevents future grants once GitHub reports it.

## Interpreting the cost test

The local run measures accepted messages, outbound bytes, asset size and drops. The existing cost model projects one continuously active game object over 720 hours and rounds up in billing blocks. It omits other objects, shared services, database, storage, media and processing. A short synthetic sample cannot establish a profitable price. Validate sustained usage and the maximum cost between readings for each service before enabling billing. The spending cutoff reacts to the last measured total and cannot guarantee a zero overrun.
