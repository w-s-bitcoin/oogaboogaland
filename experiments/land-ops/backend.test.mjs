// Two actual backend builds, then one managed-only patch. No owner sources,
// live services or cloud credentials are needed for this operator rehearsal.
import test from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { digest } from "../player-sdk/package.mjs";
import { defaultThree } from "../player-sdk/versions.mjs";
import { localSites, landOrigin } from "../player-sdk/land-server.mjs";
import { pinPath, root, spec, write } from "../native-lands/source.mjs";
import { json } from "../native-lands/artifact.mjs";
import { buildManaged } from "../land-host/managed.mjs";
import { enter, stopped } from "../native-lands/service-fixture.mjs";
import { frozen, lands } from "./backend-bundles.mjs";
import { stagingPlan } from "./backend-staging.mjs";
import { operator } from "./backend.mjs";

function preview(tmp) {
  const { BREAKWATER_HOST, BREAKWATER_CATALOG } = process.env;
  if (BREAKWATER_HOST || BREAKWATER_CATALOG)
    return { host: resolve(BREAKWATER_HOST), catalog: resolve(BREAKWATER_CATALOG) };
  const sites = localSites(8270);
  const body = '<meta id="ooga-parent" name="ooga-parent" content="' + sites.chamber + '"><title>Breakwater backend fixture</title>';
  const row = { id: "breakwater", three: defaultThree, origin: landOrigin(sites, "breakwater"),
    file: "land-breakwater-" + digest(body) + ".html" };
  write(tmp, "games/" + row.file, body);
  write(tmp, "games/releases.json", { sites, releases: [row] });
  write(tmp, "catalog.json", [{ ...row, rooms: true, voice: true, primaryCombat: 3,
    duels: { name: "Pier", x: [-8,8], z: [-8,8], floor: 0 } }]);
  return { host: tmp, catalog: join(tmp, "catalog.json") };
}

// Use synthetic review records in the temporary checkout. No owner registry
// or account catalog in the developer's working tree is edited.
async function stageFixtures(t, base, op, checkout, initial) {
  const pin = op.status().breakwater.active;
  const previous = frozen(base, "breakwater", pin), r = previous.receipt;
  const host = join(base, "account-build"), sites = { chamber: "https://obl.example", lands: "https://lands.example" };
  const game = readFileSync(join(previous.dir, "games", r.file), "utf8")
    .replace('name="ooga-parent" content="' + r.chamber + '"', 'name="ooga-parent" content="' + sites.chamber + '"');
  const row = { id: r.id, origin: landOrigin(sites, r.id), three: r.three, file: "land-breakwater-" + digest(game) + ".html" };
  write(host, "games/" + row.file, game);
  write(host, "games/releases.json", { sites, releases: [row] });
  const approved = { ...row, rooms: true, voice: true, managed: true, primaryCombat: r.combat, duels: r.arena,
    commit: "2".repeat(40), reviewId: "3".repeat(64), repository: "owner/breakwater" };
  const catalog = join(host, "catalog.json");
  write(host, "catalog.json", { chamber: sites.chamber, releases: [approved] });
  assert.throws(() => buildManaged(host, r.id, "production", join(base, "old-catalog")), /matching chamber roster/);
  await assert.rejects(op.staging("breakwater", pin.id, host), /matching chamber roster/);
  approved.roster = 32;
  writeFileSync(catalog, JSON.stringify({ chamber: sites.chamber, releases: [approved] }));
  const plan = await op.staging("breakwater", pin.id, host);
  const config = json(join(plan.directory, "service/wrangler.json"));
  assert.equal(plan.status, "dry-run");
  assert.equal(config.vars.LAND_MULTIPLAYER, "elastic-v1");
  assert.equal(config.vars.LAND_SEATS, "32");
  assert.equal(config.services[0].entrypoint, "ManagedLandSessions");
  assert.deepEqual(config.services[0].props, { stage: "staging", land: "breakwater",
    release: digest(game), reviewId: approved.reviewId });
  assert.equal(config.durable_objects.bindings.length, 4);
  const production = buildManaged(host, r.id, "production", join(base, "production-config"), "elastic-v1", 32);
  assert.equal(production.seats, 32);
  assert.equal(production.binding.script_name, "obl-production-breakwater");
  assert.throws(() => buildManaged(host, r.id, "production", join(base, "stress"), "crowd-local", 128), /Unsupported/);
  assert.throws(() => buildManaged(host, r.id, "staging", join(base, "other"), "elastic-v1", 32, checkout), /Alternate checkout/);
  const owners = {};
  for (const [i, land] of ["valhodl", "dsb"].entries()) {
    const old = frozen(base, land, pin);
    owners[land] = { login: "fixture", repository: "fixture/" + land, ownerId: 1, repositoryId: 2 + i,
      appId: 9, installationId: 25 };
    write(checkout, pinPath(land), { ...owners[land], land, api: 1, source: old.receipt.manifest.source,
      tag: "v1.0.0", commit: "4".repeat(40), sha256: "5".repeat(64), prerelease: false, releaseId: 10 + i, assetId: 40 + i });
  }
  write(checkout, "experiments/native-lands/owners.json", owners);
  for (const land of ["valhodl", "dsb"]) {
    const native = stagingPlan(base, initial, frozen(base, land, pin),
      { land, id: pin.id, observation: plan.observation }, checkout);
    assert.equal(native.status, "dry-run");
    assert.equal(native.game.name, "obl-" + land + "-staging");
    assert.equal(native.monitor.name, "obl-ops-staging-" + land);
    assert.equal(json(join(native.directory, "service/public/current.json")).version, initial.services[land].game);
    assert.equal(op.status()[land].active.id, initial.id);
  }
  t.diagnostic("Wrangler dry-ran all three private staging Workers and monitoring Workers. Breakwater kept the 32-seat ceiling.");
}

test("playthrough: roll a shared backend through Breakwater and both native games, then reverse each independently",
  { timeout: 420000 }, async t => {
    const tmp = mkdtempSync(join(root, "untracked/backend-test-"));
    const checkout = join(tmp, "source"), base = join(tmp, "store"), client = preview(tmp);
    let op = operator(base);
    t.after(async () => {
      await op.close();
      rmSync(tmp, { recursive: true, force: true });
    });
    assert.throws(() => operator(base), /EEXIST/);
    for (const file of ["worker/src", "worker/crowd", "worker/motion", "worker/test", "worker/migrations", "worker/package.json",
      "wrangler.movement.staging.jsonc", "src/js", "src/character-fallbacks.json", "scripts/rescue-routes.mjs",
      "experiments/native-lands/state.js", "experiments/player-sdk/room-server.mjs", "experiments/player-sdk/versions.mjs",
      "experiments/land-host/elastic.test.mjs", "experiments/land-host/room-client.js",
      "experiments/land-host/voice-panel.js", "experiments/player-sdk/land-voice.js",
      ...lands.slice(1).flatMap(land => spec(land).paths.filter(path => path.endsWith(".css")))])
      cpSync(join(root, file), join(checkout, file), { recursive: true });
    const prepare = n => op.prepare({ ...client, checkout, version: "1.0." + n, revision: String(n).repeat(40) });
    const service = land => op.active(land);
    const initial = await prepare(0);
    t.diagnostic("Initial release " + initial.id + ", " + initial.checks.passed + " contracts");
    assert.deepEqual(initial.tested, lands);
    await assert.rejects(prepare(0), /already frozen/);
    await assert.rejects(op.change("promote", "dsb", initial.id), /Breakwater/);
    assert.deepEqual((await op.rollout(initial.id)).promoted, ["breakwater"]);
    const status = (await (await service("breakwater")).operations.report()).status;
    assert.equal(status.spending, "global");
    assert.equal(status.monthly.spentMicros, undefined);
    assert.deepEqual((await op.rollout(initial.id)).promoted, ["valhodl", "dsb"]);
    for (const land of ["valhodl", "dsb"]) {
      const { observation } = op.status()[land];
      assert.equal(observation.spending, "global");
      assert.ok(observation.measuredAt >= op.status().breakwater.activatedAt);
      assert.ok(!("spentMicros" in observation) && !("cap" in observation));
    }
    assert.deepEqual((await op.rollout(initial.id)).promoted, []);
    await stageFixtures(t, base, op, checkout, initial);
    // A narrower cap on an existing service takes precedence after an upgrade.
    assert.equal((await op.observe(initial.id, 1000, 100, Date.now())).spending, "land");
    for (const land of lands) {
      const host = await service(land);
      if (host.native) await host.game.seedWorld();
      else await host.change("limits", { limits: { requests: 456 } });
    }

    // Refuse a game change even when the release is otherwise well-formed.
    const weapon = join(checkout, "src/js/keep-combat.js"), original = readFileSync(weapon);
    appendFileSync(weapon, "\n// Separate gameplay change\n");
    await assert.rejects(prepare(1), /valhodl game/);
    writeFileSync(weapon, original);
    const policy = join(checkout, "worker/src/land-operations.js");
    const text = readFileSync(policy, "utf8");
    writeFileSync(policy, text.replace("return { land: this.land,", "return { testPatch: 1, land: this.land,"));
    const patch = await prepare(1);
    t.diagnostic("Shared release " + patch.id + ", " + patch.checks.passed + " contracts");
    assert.equal(patch.checks.starter.players, 2);
    assert.equal(patch.checks.starter.client, initial.checks.starter.client);
    assert.notEqual(patch.checks.starter.worker, initial.checks.starter.worker);
    const { hosted } = patch.checks.starter;
    assert.equal(hosted.platform, "elastic-v1");
    assert.equal(hosted.client, initial.checks.starter.client);
    assert.notEqual(hosted.worker, initial.checks.starter.hosted.worker);
    t.diagnostic(patch.checks.starter.archive + " exchanged movement with the same client in the ordinary room and across " +
      hosted.scaling.homes + " homes and " + hosted.scaling.owners + " owners with " + hosted.players + " players");
    assert.deepEqual(patch.affected, lands);
    for (const land of lands) {
      assert.equal(patch.services[land].contract, initial.services[land].contract);
      assert.notEqual(patch.services[land].worker, initial.services[land].worker);
      assert.equal(op.status()[land].active.id, initial.id);
    }
    const promote = land => op.change("promote", land, patch.id);
    await assert.rejects(promote("valhodl"), /Breakwater/);
    const dsb = await service("dsb"), players = [];
    try {
      for (const id of [101,102]) players.push(await enter(dsb, id));
      await op.change("hold", "dsb", initial.id);
      assert.deepEqual((await op.rollout(patch.id)).promoted, ["breakwater"]);
      const canary = await service("breakwater");
      assert.equal((await canary.status()).testPatch, 1);
      assert.equal((await canary.status()).limits.requests, 456);
      await assert.rejects(op.rollout(patch.id), /Measure the current/);
      await assert.rejects(op.observe(initial.id, 1000, 200, Date.now()), /current Breakwater/);
      await assert.rejects(op.observe(patch.id, 2000, 200, Date.now()), /cannot change/);
      await op.observe(patch.id, 1000, 200, Date.now());
      const journal = await canary.operations.report();
      assert.equal(journal.status.routed, true);
      assert.ok(journal.events.some(event => event.action === "spend" && event.result === "applied"));
      t.diagnostic("The private Core route and LandMeter confirmed the pilot reading");
      await canary.change("drain");
      await assert.rejects(promote("valhodl"), /Unhealthy breakwater/);
      await canary.change("resume");
      const result = await op.rollout(patch.id);
      assert.deepEqual(result.promoted, ["valhodl"]);
      assert.deepEqual(result.held, ["dsb"]);
      assert.equal(op.status().valhodl.observation.spentMicros, 200);
      await assert.rejects(promote("dsb"), /on hold/);
      assert.equal((await op.advance(patch.id)).status, "No eligible land");
      assert.equal(await service("dsb"), dsb);
      assert.equal((await dsb.status()).players, 2);
      assert.ok(players.every(p => p.ws.readyState === WebSocket.OPEN));
      await op.change("resume", "dsb", initial.id);
      assert.deepEqual((await op.rollout(patch.id)).held, ["dsb"]);
      await assert.rejects(promote("dsb"), /Drain players/);
      await Promise.all([...players.map(stopped), dsb.change("stop")]);
      await dsb.change("resume");
    } finally {
      for (const player of players) { player.link.close(); player.ws.close(); }
    }
    assert.equal((await op.advance(patch.id)).land, "dsb");
    assert.equal((await op.rollout(patch.id)).status, "Complete");
    t.diagnostic("A fresh meter reading unlocked Valhodl. DSB stayed online for two players and advanced after they left.");
    for (const land of ["dsb", "valhodl"]) {
      const host = await service(land);
      assert.equal((await host.status()).testPatch, 1);
      assert.ok(await host.game.change());
    }

    // Only the managed service changes. Do not restart or retest native saves.
    const room = join(checkout, "worker/src/managed-land.js");
    const current = readFileSync(room, "utf8");
    const patched = current.replace("object.body, { headers }", 'object.body, { headers: { ...headers, "X-Test": "1" } }');
    assert.notEqual(patched, current, "The isolated Breakwater response must change before compilation");
    writeFileSync(room, patched);
    const managed = await prepare(2);
    assert.deepEqual(managed.affected, ["breakwater"]);
    assert.deepEqual(managed.tested, ["breakwater"]);
    await assert.rejects(op.change("promote", "dsb", managed.id), /unaffected/);
    await assert.rejects(op.observe(patch.id, 1000, 800, Date.now()), /spentMicros-warning/);
    assert.equal((await service("breakwater").then(h => h.status())).admitting, true);
    t.diagnostic("The budget warning blocked rollout without stopping the active game");
    t.diagnostic("Managed-only release checked " + managed.tested.join(", "));
    const changed = join(base, "releases", managed.id, "breakwater/service.js");
    appendFileSync(changed, "\n// changed after review\n");
    await assert.rejects(op.change("promote", "breakwater", managed.id), /Changed backend files/);
    await op.close();
    op = operator(base);
    for (const land of ["valhodl", "dsb", "breakwater"]) {
      const others = lands.filter(id => id !== land);
      const siblings = others.map(id => [id, op.status()[id].active.id]);
      await assert.rejects(op.change("rollback", land, initial.id), /Stale/);
      await op.change("rollback", land, patch.id);
      const restored = await service(land);
      const info = await restored.status();
      assert.equal(info.testPatch, undefined);
      if (restored.native) {
        const state = JSON.parse(await restored.game.readWorld());
        assert.equal(land === "valhodl" ? state.boats : state.companions, 1);
      } else assert.equal(info.limits.requests, 456);
      for (const [id, previous] of siblings) assert.equal(op.status()[id].active.id, previous);
      await assert.rejects(promote(land), /obsolete/);
      t.diagnostic(land + " reversed independently, later writes retained");
    }
  });
