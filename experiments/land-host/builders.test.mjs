// Run after npm run build and npm run land:pack. No GitHub, billing or live OBL requests.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import test from "node:test";
import { Budget } from "../../worker/src/land-operations.js";
import { zeroUsage } from "../../scripts/phase-budget.mjs";
import { compile, json } from "../native-lands/artifact.mjs";
import { enter, event, serviceFixture, stopped, traffic } from "../native-lands/service-fixture.mjs";
import { busyMonth } from "../land-ops/meter.mjs";
import { root as checkout } from "../native-lands/source.mjs";
import { assetFile, digest } from "../player-sdk/package.mjs";
import { installLands } from "../player-sdk/release.mjs";
import { BuilderDesk } from "./builders.mjs";
import { approveRooms, approveShells, writeHost } from "./host-output.mjs";
import { buildManaged } from "./managed.mjs";
import { reviewedLand } from "./review.mjs";
import { sitePlayers, stagePlayers } from "./site.mjs";
import { approvedRegistry } from "./rollout-plan.mjs";
import { scanReleases } from "./releases.mjs";
import { installStarter } from "./starter-fixture.mjs";
import { stageStarter } from "./stage-starter.mjs";
import { starterVersion } from "./starter.mjs";

function github(request, path) {
  const { repository, tag, commit } = request, base = "/repos/" + repository;
  const [login, name] = repository.split("/"), owner = { id: 73, type: "User", login };
  const permissions = { contents: "read", metadata: "read" };
  const installation = { id: 19, app_id: 11, account: owner, permissions, repository_selection: "selected" };
  const repo = { id: 34, full_name: repository, owner, private: false };
  const bytes = readFileSync(path);
  const asset = { id: 46, name: assetFile, state: "uploaded", size: bytes.length, digest: "sha256:" + digest(bytes) };
  const release = { id: 23, tag_name: tag, published_at: "2026-01-02", prerelease: false, assets: [asset] };
  const app = { appId: 11, slug: "obl-lands", jwt: "fixture" };
  let downloads = 0;
  return { app, installation, release, downloads: () => downloads, request: async (url, options) => {
    const { pathname, origin } = new URL(url);
    assert.equal(origin, "https://api.github.com");
    if (options.method === "POST") {
      assert.equal(pathname, "/app/installations/19/access_tokens");
      assert.deepEqual(JSON.parse(options.body), { repositories: [name], permissions: { contents: "read" } });
      return Response.json({ token: "local", permissions });
    }
    assert.equal(options.method, "GET");
    if (pathname === "/app") return Response.json({ id: app.appId, slug: app.slug, permissions });
    if (pathname === base + "/installation") return Response.json(installation);
    if (pathname === "/installation/repositories") return Response.json({ total_count: 1, repositories: [repo] });
    if (pathname === base + "/releases") return Response.json([release]);
    if (pathname === base + "/releases/latest" || pathname === base + "/releases/tags/" + tag) return Response.json(release);
    if (pathname === base + "/git/ref/tags/" + tag) return Response.json({ object: { type: "commit", sha: commit } });
    if (pathname === base + "/releases/assets/46") {
      downloads++;
      return new Response(bytes);
    }
    assert.fail(pathname);
  } };
}

const capabilities = ["rooms","duels","voice","shell","stream"];
const monthOf = now => new Date(now).toISOString().slice(0, 7);
// Keep Worker entry points with the same physical checkout as their imports.
// The standalone install itself still gets an empty npm cache and package.
const fresh = () => mkdtempSync(join(checkout, "untracked/obl-onboard-"));
const commit = "a".repeat(40);

test("rule: a cold start, outdated reading or new billing month cannot extend hosting", () => {
  const version = "b".repeat(64), reviewId = "c".repeat(64), land = "cove";
  const now = Date.UTC(2026, 0, 31, 23, 50);
  const make = state => new Budget(land, version, false, state, now, 8, reviewId);
  const first = make();
  const grant = { action: "hosting", release: version, reviewId, land, revision: 0, month: monthOf(now),
    ceiling: 15000000, spentMicros: 1000, measuredAt: now };
  assert.equal(first.admit("visit", version, 0, now), 410);
  assert.throws(() => first.change({ ...grant, reviewId: version }, 0, 0, now), /Invalid hosting/);
  const state = first.change(grant, 0, 0, now);
  assert.equal(make(state).admit("visit", version, 0, now), 204);
  assert.equal(make(state).packet(null, now + 600000), false);
  const next = now + 3600000;
  const renewal = make(state).change({ ...grant, month: monthOf(next), measuredAt: next, revision: 1 }, 0, 0, next);
  assert.equal(make(renewal).packet(null, next + 900000), false);
  assert.equal(make(renewal).blocked(version, next), false);
  assert.equal(make(renewal).change({ ...grant, action: "stop", revision: 2 }, 0, 0, next).hosting, undefined);
});

async function prepare(t, tmp, land, project) {
  const archive = "create-obl-land-" + starterVersion + ".tgz";
  const expected = digest(readFileSync(join(checkout, "untracked/land-starter/dist", archive)));
  const directory = join(tmp, "releases");
  assert.throws(() => stageStarter("0".repeat(64), directory), /tested starter/);
  const frozen = stageStarter(expected, directory);
  assert.equal(stageStarter(expected, directory), frozen);
  const starter = await installStarter(tmp, frozen);
  assert.equal(starter.digest, expected);
  const dir = project || join(tmp, land), out = join(tmp, "release");
  const cli = join(starter.root, "experiments/land-host/starter.mjs");
  const build = () => execFileSync(process.execPath, [cli, dir, "--release=v1.0.0",
    "--commit=" + commit, "--out=" + out], { cwd: tmp, stdio: "pipe" });
  if (!project) {
    const { connected } = starter.project(dir, true, { duels: true, voice: true, stream: true });
    assert.throws(build, /Set your GitHub repository/);
    const file = join(connected, "land.json");
    writeFileSync(file, JSON.stringify({ ...json(file), repository: "new-builder/" + land }));
  }
  build();
  const request = json(join(out, "submission.json"));
  assert.equal(request.land, land);
  if (!project) {
    const setup = () => execFileSync(process.execPath, [cli, dir, "--release-workflow"], { cwd: tmp, stdio: "pipe" });
    setup();
    setup();
    const workflow = join(dir, ".github/workflows/obl-land.yml");
    assert.match(readFileSync(workflow, "utf8"), /gh release create/);
    execFileSync(process.execPath, [".github/obl-package.mjs", commit, request.repository], { cwd: dir });
    assert.equal(digest(readFileSync(join(dir, assetFile))), request.sha256);
    writeFileSync(workflow, "# Custom workflow\n");
    assert.throws(setup, /Review existing file/);
    assert.equal(readFileSync(workflow, "utf8"), "# Custom workflow\n");
  }
  const fixture = github(request, join(out, assetFile)), root = join(tmp, "private");
  let desk = new BuilderDesk("local", root, fixture);
  t.after(() => desk.close());
  await assert.rejects(desk.submit(request), /not approved/);
  const pin = { land, repository: request.repository, ownerId: 73, repositoryId: 34, installationId: 19 };
  await desk.enroll(pin);
  fixture.installation.id++;
  await assert.rejects(desk.submit(request), /Installation changed/);
  fixture.installation.id--;
  const scan = () => scanReleases(desk, desk.activeLands());
  const [pending] = await scan();
  const { reviewId } = pending;
  assert.equal(pending.status, "awaiting review", pending.reason);
  assert.deepEqual(await scan(), [pending]);
  assert.equal(fixture.downloads(), 1);
  if (!project) {
    desk.fixture = { ...fixture, request: (url, options) => url.endsWith("/releases/latest") ?
      new Response(null, { status: 404 }) : fixture.request(url, options) };
    assert.deepEqual(await scan(), [{ land, status: "no stable release" }]);
    const pilot = { ...request, tag: "v1.1.0-pilot.1" };
    desk.fixture = github(pilot, join(out, assetFile));
    desk.fixture.release.prerelease = true;
    assert.match((await scan())[0].reason, /stable release/);
    const submitted = await desk.submit(pilot);
    assert.equal(submitted.state, "pending");
    desk.reject(submitted.reviewId);
    desk.fixture = fixture;
  }
  const input = { stage: "local", channel: "builders", mode: "preview", port: 8290,
    lands: [{ id: land, repository: request.repository, reviewId: "approved" }] };
  assert.throws(() => approvedRegistry(input, desk), /No approved/);
  assert.throws(() => desk.registration(reviewId), /not approved/);
  if (!project) {
    fixture.release.id++;
    assert.match((await scan())[0].reason, /tag or asset changed/);
    await assert.rejects(desk.approve(reviewId, capabilities), /changed during review/);
    fixture.release.id--;
    await assert.rejects(desk.approve(reviewId, ["stream"]), /Unsupported/);
  }
  const registration = await desk.approve(reviewId, capabilities);
  const approved = approvedRegistry(input, desk);
  assert.deepEqual(approved.lands, [registration]);
  assert.equal((await scan())[0].status, "approved");
  assert.throws(() => approvedRegistry({ ...input, mode: "accounts" }, desk), /environment/);
  assert.throws(() => approvedRegistry({ ...input, lands: [{ ...registration, rooms: false }] }, desk), /differs/);
  desk.close();
  desk = new BuilderDesk("local", root, fixture);
  assert.deepEqual(desk.registration(reviewId), registration);
  assert.throws(() => reviewedLand(reviewId, { root, accounts: true }), /local travel/);
  const pkg = reviewedLand(reviewId, { root });
  const sites = approved.sites, games = join(tmp, "games");
  mkdirSync(games);
  mkdirSync(join(tmp, "play"));
  const runtime = starter.packed.starterAssets();
  const releases = installLands(games, [pkg], (_, combat) => runtime.three + "\n;\n" + runtime.adapters.get(combat), sites);
  Object.assign(releases[0], { reviewId, commit: pkg.review.commit });
  const ids = key => approved.lands.filter(row => row[key]).map(row => row.id);
  approveRooms(releases, ids("rooms"), ids("voice"), ids("duels"));
  approveShells(releases, ids("shell"), sites, ids("stream"));
  writeHost(tmp, { sites, releases, accounts: true });
  const catalog = json(join(tmp, "catalog.json"));
  // The deferred island scene receives the approved player options only.
  const [player] = sitePlayers(tmp).players;
  assert.equal(player.id, land);
  assert.equal(player.primaryCombat, releases[0].primaryCombat);
  assert.deepEqual(player.duels, releases[0].duelArena);
  assert.ok(player.rooms && player.shell && player.voice && player.stream);
  assert.match(player.policy, /^[a-f0-9]{64}$/);
  assert.equal(player.reviewId, undefined);
  const island = join(tmp, "island");
  const { html, script } = stagePlayers(tmp, island, "worker-src 'self';");
  assert.equal(html, "worker-src 'self'; frame-src " + player.origin + "/" + player.file + ";");
  assert.ok(!script.includes(reviewId) && !script.includes("local-body") && !script.includes("landChatFixture("));
  assert.ok(readFileSync(join(island, "x", player.slug, "index.html"), "utf8").includes("/bifrost#/x/" + player.slug));
  const change = patch => writeFileSync(join(tmp, "catalog.json"), JSON.stringify({
    ...catalog, releases: [{ ...catalog.releases[0], ...patch }]
  }));
  change({ shell: false });
  assert.throws(() => sitePlayers(tmp), /Invalid managed player grants/);
  change({ file: "land-" + land + "-" + "0".repeat(64) + ".html" });
  assert.throws(() => sitePlayers(tmp), /unmatched island release/);
  change({ rooms: false, voice: false, stream: false, shell: false, duels: null });
  const solo = sitePlayers(tmp).players[0];
  assert.ok(!solo.rooms && !solo.shell && !solo.voice && !solo.stream && !solo.duels);
  assert.notEqual(solo.policy, player.policy);
  change({});
  const service = join(tmp, "room"), receipt = buildManaged(tmp, land, "local", service);
  assert.equal(receipt.platform, "elastic-v1");
  assert.equal(receipt.seats, 8);
  const configFile = join(service, "wrangler.json");
  const host = await serviceFixture({ tmp, dir: service, target: tmp, receipt, config: json(configFile),
    bundle: compile(configFile, tmp), operations: true, after: fn => t.after(fn) })();
  return { desk, catalog, host, fixture, reviewId };
}

async function accounts(db) {
  await db.exec([
    "CREATE TABLE players (id INTEGER PRIMARY KEY,banned_at INTEGER)",
    "CREATE TABLE sessions (player_id INTEGER,token_hash TEXT,expires_at INTEGER)",
    "CREATE TABLE character_blocks (player_id INTEGER)",
    "CREATE TABLE player_equipment (player_id INTEGER,item TEXT,version TEXT,size INTEGER,revision INTEGER,declined TEXT,wardrobe TEXT,pet_trip INTEGER)",
    "INSERT INTO players VALUES (1,NULL),(2,NULL)",
    "INSERT INTO sessions VALUES (1,'test',unixepoch()+600),(2,'test',unixepoch()+600)",
    "INSERT INTO player_equipment VALUES (1,'none',NULL,95,1,NULL,NULL,1)"
  ].join(";\n") + ";");
}

async function checkGear(host) {
  const a = await enter(host, 1), b = await enter(host, 2);
  const profile = () => event(b.ws, "message", e => typeof e.data === "string" && e.data.startsWith("{") &&
    JSON.parse(e.data).type === "profile", "account equipment").then(e => JSON.parse(e.data).appearance);
  const first = profile();
  a.ws.send(JSON.stringify({ equipment: { size: 120 }, away: false }));
  assert.deepEqual(await first, { equipment: { selection: { item: "none", version: null }, size: 95, wardrobe: null }, away: true });
  await host.accounts.prepare("UPDATE player_equipment SET item=NULL,size=100,revision=2,pet_trip=-2").run();
  const second = profile();
  await host.game.refreshLooks();
  assert.deepEqual(await second, { equipment: { selection: null, size: 100, wardrobe: null }, away: false });
  return [a,b];
}

const cases = [["beacon-meadow", null]];
if (process.env.BREAKWATER_PROJECT) cases.push(["breakwater", resolve(process.env.BREAKWATER_PROJECT)]);
for (const [land, project] of cases) test("contract: " + land + " from invited builder to two players and withdrawal", { timeout: 180000 }, async t => {
  const tmp = fresh();
  try {
    const { desk, catalog, host, fixture, reviewId } = await prepare(t, tmp, land, project);
    const { report, call } = host.operations;
    const status = async () => (await report()).status;
    const apply = cmd => call("Manager", "change", cmd);
    await accounts(host.accounts);
    await host.upload();
    assert.equal((await host.joinPlayer(1)).status, 410);
    assert.equal(await host.health(), 410);
    const current = await status(), month = current.period.month;
    const counters = { stage: "local", land, month, measuredAt: Date.now(), usage: zeroUsage() };
    const grant = () => desk.hosting(current, catalog, counters);
    await assert.rejects(grant(), /No settled/);
    const payment = { land, month, reference: "local-settlement-1", cents: 1900, reserveMicros: 4000000 };
    const plan = desk.payment(payment);
    assert.equal(plan.ceiling, 15000000);
    const next = current.period.end + 1;
    assert.throws(() => desk.payment({ ...payment, month: monthOf(next) }, next), /Wrong monthly rate/);
    const renewal = { ...payment, month: monthOf(next), cents: 2900, reserveMicros: 6000000 };
    assert.throws(() => desk.payment(renewal, next), /UNIQUE/);
    assert.equal(desk.payment({ ...renewal, reference: "local-settlement-2" }, next).ceiling, 23000000);
    fixture.installation.suspended_at = "2026-01-02";
    await assert.rejects(grant(), /selected-repository/);
    delete fixture.installation.suspended_at;
    await assert.rejects(desk.hosting(current, { releases: [{ ...catalog.releases[0], stream: false }] }, counters), /Catalog/);
    await assert.rejects(desk.hosting(current, { releases: [{ ...catalog.releases[0], duels: {} }] }, counters), /Catalog/);
    const approval = await grant();
    assert.equal((await apply(approval)).admitting, true);
    await assert.rejects(apply(approval), /fresh land status/);
    const response = await host.asset();
    assert.equal(response.status, 200);
    assert.equal(digest(new Uint8Array(await response.arrayBuffer())), host.version);
    assert.equal((await host.joinPlayer(3)).status, 403);
    const players = await checkGear(host);
    const load = await traffic(host, players);
    const used = await status(), p = used.period;
    assert.equal(used.players, 2);
    assert.ok(p.assetBytes > 0 && p.messages > 0 && p.wireBytes > 0);
    const usage = { ...zeroUsage(), http: p.requests, upgrades: p.joins, received: p.messages, objectMs: load.elapsedMs };
    const updated = await desk.hosting(used, catalog, { ...counters, measuredAt: Date.now(), usage });
    const active = await apply(updated);
    assert.ok(active.period.spentMicros > 0);
    t.diagnostic(JSON.stringify({ ...load, assetBytes: p.assetBytes, busyMonthObjectUsd: busyMonth(load),
      partialMeterMicros: active.period.spentMicros, ceiling: plan.ceiling }));
    const closed = Promise.all(players.map(stopped));
    if (project) {
      desk.revoke(reviewId);
      assert.equal((await scanReleases(desk, [land]))[0].status, "revoked");
      assert.throws(() => desk.latest(land), /not approved/);
      assert.equal((await apply(desk.withdrawal(active))).mode, "stop");
      assert.throws(() => desk.registration(reviewId), /not approved/);
    } else {
      const exhausted = await desk.hosting(active, catalog, { ...counters, measuredAt: Date.now(),
        usage: { ...usage, otherMicros: plan.ceiling } });
      assert.equal((await apply(exhausted)).hostingBlocked, true);
      desk.suspend(land);
      assert.deepEqual(desk.activeLands(), []);
      assert.equal((await apply(desk.withdrawal(await status()))).mode, "stop");
      assert.throws(() => desk.registration(reviewId), /not approved/);
    }
    await closed;
    assert.equal((await host.joinPlayer(1)).status, 410);
    assert.equal(await host.health(), 410);
    await host.stop();
  } finally { t.after(() => rmSync(tmp, { recursive: true, force: true })); }
});
