// Rehearse the operator path against two independent, populated workerd
// services. All GitHub traffic stays inside the release fixtures.
import test from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { github } from "./github-fixture.mjs";
import { packageSource } from "./package.mjs";
import { scan } from "./intake.mjs";
import { scanReleases } from "../land-host/releases.mjs";
import { deploy, status } from "./deploy.mjs";
import { localGateway } from "./serve.mjs";
import { root, spec, seed, write } from "./source.mjs";

const lands = ["valhodl", "dsb"];
function fixture(t) {
  const dir = mkdtempSync(join(root, "untracked/native-rollout-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const base = join(dir, "deploy"), checkout = join(dir, "reviewed"), owners = {}, repos = {};
  for (const file of ["worker/src", "src/js", "experiments/native-lands/state.js"])
    cpSync(join(root, file), join(checkout, file), { recursive: true });
  for (const [i, land] of lands.entries()) {
    const login = "owner" + i;
    owners[land] = { login, repository: login + "/" + land, repositoryId: 91 + i, ownerId: 73 + i,
      appId: 9, installationId: 25 };
    repos[land] = seed(land, join(dir, land));
    assert.ok(existsSync(join(repos[land], ".github/workflows/native-release.yml")));
    cpSync(join(repos[land], "src"), join(checkout, "src"), { recursive: true });
  }
  write(checkout, "experiments/native-lands/owners.json", owners);
  const options = (land, version) => {
    const bytes = packageSource(repos[land], String(version).repeat(40));
    const api = github(bytes, { latest: true, tag: "v1.0." + version, ...owners[land] });
    return { checkout, store: dir, request: api.request,
      credentials: async () => ({ appId: 9, slug: "obl-lands", jwt: "fixture" }) };
  };
  return { base, checkout, options, repos, gateway: localGateway(base),
    scan: (land, version) => scan(land, options(land, version)),
    // The test alone simulates accepting a review. The CLI reads the trusted checkout.
    accept: review => cpSync(join(review.dir, "tree"), checkout, { recursive: true }),
    deploy: (land, expected, extra) => deploy(land, "local", expected, { checkout, base, apply: true, ...extra }),
    status: land => status(land, "local", base)
  };
}

test("contract: publishing a stable owner tag queues review only and one failed intake leaves the other available", async t => {
  const f = fixture(t), options = f.options("dsb", 1);
  const result = await scanReleases({ activeLands: () => [] }, undefined, options);
  assert.equal(result[0].status, "blocked");
  assert.equal(result[1].status, "awaiting review");
  const both = f.options("valhodl", 1);
  assert.equal((await scanReleases(null, ["valhodl"], both))[0].status, "awaiting review");
  const changed = { ...both, credentials: async () => ({ appId: 10 }) };
  assert.match((await scanReleases(null, ["valhodl"], changed))[0].reason, /App changed/);
  const file = join(f.checkout, "experiments/native-lands/owners.json");
  const owners = JSON.parse(readFileSync(file));
  owners.valhodl.installationId++;
  writeFileSync(file, JSON.stringify(owners));
  await assert.rejects(f.scan("valhodl", 1), /Installation changed/);
  assert.equal((await f.scan("dsb", 1)).dir, result[1].dir);
  assert.ok(!f.status("dsb").active);
  f.accept(result[1]);
  assert.equal((await f.scan("dsb", 1)).status, "current");
  const path = join(f.repos.dsb, "src/js/scene-dsb.js");
  appendFileSync(path, "\n// changed\n");
  await assert.rejects(f.scan("dsb", 1), /tag or asset changed/);
  appendFileSync(path, "\nconst = ;\n");
  await assert.rejects(f.scan("dsb", 2), SyntaxError);
});

test("rule: staging validates the frozen upload offline and production refuses an unstaged source", async t => {
  const f = fixture(t), options = { base: f.base, checkout: f.checkout };
  for (const land of lands) {
    const review = await f.scan(land, 1);
    f.accept(review);
    const check = await deploy(land, "staging", review.source, options);
    assert.equal(check.status, "checked");
    assert.equal(check.service, "obl-" + land + "-staging");
    assert.ok(!status(land, "staging", f.base).active);
    await assert.rejects(deploy(land, "production", review.source, options), /Stage these exact/);
    assert.ok(!status(land, "production", f.base).active);
    write(f.base, "staging/" + land + "/pending.json", check);
    await assert.rejects(deploy(land, "staging", review.source, options), /Unconfirmed deployment/);
  }
});

test("playthrough: deploy and reverse both native lands with a live sibling, retained assets and saved worlds", async t => {
  const f = fixture(t), { gateway } = f;
  const get = async (land, file = "current.json") =>
    gateway.fetch(new Request("https://test.invalid/api/native-lands/" + land + "/" + file));
  try {
    for (const land of lands) {
      const first = await f.scan(land, 1);
      assert.equal(first.status, "awaiting review");
      f.accept(first);
      const released = await f.deploy(land, first.source);
      assert.equal(released.service, "obl-" + land + "-local");
      assert.equal((await f.deploy(land, first.source)).status, "unchanged");
      const live = await gateway.refresh(land);
      await live.game.populate();
      assert.equal((await (await get(land)).json()).source, first.source);
    }
    for (const land of lands) {
      const other = lands.find(key => key !== land);
      const sibling = await gateway.refresh(other), original = await gateway.refresh(land);
      const before = f.status(land), siblingId = f.status(other).active;
      const plan = spec(land), css = plan.paths.find(p => p.endsWith(".css"));
      appendFileSync(join(f.repos[land], css), "\n.release-test { color: tan }\n");
      const server = join(f.repos[land], plan.server[0]);
      const code = readFileSync(server, "utf8");
      writeFileSync(server, code.replace(/tickMs:\s*\d+/, "tickMs: 505"));
      const second = await f.scan(land, 2);
      assert.equal(second.status, "awaiting review");
      assert.deepEqual(second.changes, [css, plan.server[0]]);
      await assert.rejects(f.deploy(land, second.source), /Reviewed source/);
      f.accept(second);
      const updated = await f.deploy(land, second.source);
      assert.notEqual(updated.worker, before.worker);
      const next = await gateway.refresh(land);
      assert.notEqual(next, original);
      assert.equal((await (await get(land)).json()).source, second.source);
      assert.equal((await get(land, original.release.manifest.version + "/scene.js")).status, 200);
      const saved = await next.game.inspectWorld();
      assert.equal(land === "dsb" ? saved.companions : saved.boats, 2);
      assert.ok(await next.game.change());
      assert.equal(await gateway.refresh(other), sibling);
      assert.equal((await get(other)).status, 200);
      assert.equal(f.status(other).active, siblingId);

      // A coordinated change never replaces the healthy service.
      const shared = join(f.checkout, plan.shared[0]), approvedShared = readFileSync(shared);
      appendFileSync(join(f.repos[land], plan.shared[0]), "\n// new shared contract\n");
      const changed = await f.scan(land, 3);
      assert.equal(changed.status, "requires Core");
      f.accept(changed);
      await assert.rejects(f.deploy(land, changed.source), /shared contract/);
      assert.equal(f.status(land).active, updated.active);
      await assert.rejects(f.deploy(land, before.active, { rollback: true }), /Expected current/);
      const roll = await f.deploy(land, updated.active, { rollback: true });
      assert.equal(roll.worker, before.worker);
      await assert.rejects(f.deploy(land, roll.active, { rollback: true }), /held/);
      const reverted = await gateway.refresh(land);
      assert.equal((await (await get(land)).json()).source, before.source);
      assert.equal((await get(land, next.release.manifest.version + "/scene.css")).status, 200);
      const latest = await reverted.game.inspectWorld();
      assert.equal(land === "dsb" ? latest.companions : latest.boats, 1);
      assert.equal(await gateway.refresh(other), sibling);
      f.accept(second);
      // Review trees are patches. Switching the pin alone leaves the later
      // shared source behind. Restore the full v1.0.2 checkout for the hold.
      await assert.rejects(f.deploy(land, second.source), /Reviewed source/);
      writeFileSync(shared, approvedShared);
      await assert.rejects(f.deploy(land, second.source), /held/);
    }
    const service = await gateway.refresh("dsb");
    appendFileSync(join(service.release.dir, "service.js"), "\n// unexpected edit");
    assert.throws(() => f.status("dsb"), /Changed release artifact/);
    assert.equal((await get("valhodl")).status, 200);
  } finally { await gateway.close(); }
});
