// Each call boots a new local workerd over the previous SQLite files. No real
// account, origin, deployment credentials or production namespace is used.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { localWorld, recover } from "./state-lab.mjs";
import { archive, migrate } from "./migration.mjs";
import { fingerprint } from "./state.js";
import { root, spec } from "./source.mjs";

async function setup(t, land) {
  const dir = await mkdtemp(join(root, "untracked/native-transfer-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return { dir, backups: join(dir, "backups"), boot: fn => localWorld(land, dir, fn) };
}

for (const land of ["valhodl", "dsb"]) {
  const keep = land === "valhodl";
  test("contract: " + land + " resumes a sealed handoff, restores a backup and reverses with later writes", async t => {
    const { dir, backups, boot } = await setup(t, land);
    const before = await boot(pair => pair.core.populate());
    if (keep) {
      assert.deepEqual(before.hulls, [3, 7, 3, 7]);
      assert.ok(before.raiders > 0);
    } else assert.deepEqual(before, { strays: 300, piles: 2, adopted: 2, owners: 2, companions: 2 });
    const hash = await boot(async (pair, move) => {
      await move("core", "drain");
      const frozen = await move("core", "backup");
      assert.equal(frozen.owners, keep ? 0 : 2);
      assert.equal((await move("core", "backup")).digest, frozen.digest);
      return frozen.digest;
    });
    const file = join(backups, hash + ".json");
    assert.equal((await stat(file)).mode & 0o777, 0o600);
    const saved = await archive(backups, hash);
    await boot(async (pair, move) => {
      assert.equal((await move("core", "status")).core.phase, "frozen");
      assert.equal((await pair.core.fetch("https://test.invalid/")).status, 503);
      if (!keep) assert.equal(await pair.core.forgetAccount(spec(land).name, 73), false);
      assert.equal((await move("core", "restore", hash)).verified, hash);
      assert.equal((await pair.land.fetch("https://test.invalid/")).status, 503);
      assert.equal((await move("core", "verify", hash)).verified, hash);
      // Simulate loss of the control process after retirement, before activation.
      const interrupted = { core: pair.core, land: { transfer(op, ...args) {
        if (op === "activate") throw Error("interrupted");
        return pair.land.transfer(op, ...args);
      } } };
      await assert.rejects(migrate(interrupted, backups, "core", "commit", hash), /interrupted/);
    });
    // The temporary vault can expire while the operator is offline. Once the
    // only active copy is sealed, it must be possible to finish without it.
    await boot(async (pair, move) => {
      const state = await move("core", "status");
      assert.equal(state.core.phase, "retired");
      assert.equal(state.land.phase, "sealed");
      assert.equal((await pair.core.fetch("https://test.invalid/")).status, 503);
      assert.equal((await pair.land.fetch("https://test.invalid/")).status, 503);
      await assert.rejects(move("core", "cancel", hash), /not frozen/);
      assert.equal((await migrate(pair, join(dir, "unavailable"), "core", "commit", hash)).last, hash);
      assert.equal((await move("core", "commit", hash)).phase, "open");
    });
    assert.deepEqual(await boot(pair => pair.land.inspectWorld()), before);
    assert.deepEqual((await recover(land, dir, "core", hash)).world, before);
    const reverse = await boot(async (pair, move) => {
      assert.ok(await pair.land.change());
      await move("land", "drain");
      const next = (await move("land", "backup")).digest;
      await assert.rejects(move("core", "restore", hash), /not prepared|Stale/);
      const latest = await archive(backups, next);
      assert.equal(latest.parent, hash);
      if (keep) {
        assert.deepEqual(JSON.parse(saved.game.data).sea, JSON.parse(latest.game.data).sea);
        assert.equal(JSON.parse(latest.game.data).ships.length, 3);
      } else {
        assert.deepEqual(latest.game.data.sim.dogs, saved.game.data.sim.dogs);
        assert.deepEqual(latest.game.data.sim.piles, saved.game.data.sim.piles);
        assert.deepEqual(latest.accounts, saved.accounts.slice(1));
      }
      await move("land", "restore", next);
      await move("land", "commit", next);
      return next;
    });
    assert.notEqual(reverse, hash);
    const after = await boot(pair => pair.core.inspectWorld());
    if (keep) assert.equal(after.boats, 1);
    else assert.deepEqual(after, { ...before, owners: 1, companions: 1 });
  });

  test("rule: " + land + " rejects changed backups and incompatible worlds and can cancel a prepared move", async t => {
    const { backups, boot } = await setup(t, land);
    const hash = await boot(async (pair, move) => {
      await pair.core.populate();
      await move("core", "drain");
      return (await move("core", "backup")).digest;
    });
    const saved = await archive(backups, hash), file = join(backups, hash + ".json");
    const broken = structuredClone(saved);
    if (keep) broken.game.data = JSON.stringify({ sea: [], ships: [] });
    else broken.game.data.layout = "different";
    await writeFile(file, JSON.stringify(broken));
    await boot(async (pair, move) => {
      await assert.rejects(move("core", "restore", hash), /checksum/);
      await writeFile(file, JSON.stringify(saved));
      await assert.rejects(async () => pair.land.transfer("stage", await fingerprint(broken), broken), /Keep world|route migration/);
      const wrong = { ...saved, name: "island:crew:v1" };
      await assert.rejects(async () => pair.land.transfer("stage", await fingerprint(wrong), wrong), /Wrong world/);
      if (!keep) {
        const duplicate = structuredClone(saved);
        duplicate.accounts[1][1].dog = duplicate.accounts[0][1].dog;
        await assert.rejects(async () => pair.land.transfer("stage", await fingerprint(duplicate), duplicate), /rescue owner/);
      }
      assert.equal((await pair.land.inspectWorld()).empty, true);
      await move("core", "restore", hash);
    });
    await boot(async (pair, move) => {
      assert.equal((await move("core", "cancel", hash)).phase, "open");
      assert.equal((await pair.land.inspectWorld()).empty, true);
      await assert.rejects(move("core", "restore", hash), /Stale/);
      await pair.land.populate();
      await move("core", "drain");
      const second = await move("core", "backup");
      await assert.rejects(move("core", "restore", second.digest), /already populated/);
      await move("core", "cancel", second.digest);
    });
  });
}

test("rule: keep the normal reconnect deadline and refuse to freeze a ShipWars lobby", async t => {
  const { boot } = await setup(t, "valhodl");
  await boot(pair => pair.core.populate(35000));
  await boot(async (pair, move) => {
    const restored = await pair.core.inspectWorld();
    assert.equal(restored.ships, 2);
    assert.equal(restored.boats, 2);
    assert.equal(await pair.core.lobby(), true);
    assert.equal((await move("core", "drain")).busy, true);
    await assert.rejects(move("core", "backup"), /drain/);
    assert.equal((await move("core", "cancel")).phase, "open");
  });
});

test("rule: draining allows the current Valhodl connection to finish and refuses new arrivals", async t => {
  const { boot } = await setup(t, "valhodl");
  await boot(async (pair, move) => {
    await pair.core.populate();
    const join = () => pair.core.fetch("https://test.invalid/game/keep/keep", { headers: {
      Upgrade: "websocket", "x-game-name": spec("valhodl").name,
      "x-player-id": "42", "x-player-login": "test42", "x-player-contributor": "1"
    } });
    const connected = await join();
    assert.equal(connected.status, 101);
    connected.webSocket.accept();
    try {
      assert.equal((await move("core", "drain")).players, 1);
      assert.equal((await join()).status, 503);
      await assert.rejects(move("core", "backup"), /drain/);
      assert.equal((await move("core", "cancel")).players, 1);
    } finally { connected.webSocket.close(1000, "finished"); }
  });
});
