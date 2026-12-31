// One private migration with three separate Workers and a synthetic caller.
// Only the caller and the test hosts expose the fixture methods.
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { join, relative } from "node:path";
import { compile, json } from "./artifact.mjs";
import { build } from "./build.mjs";
import { movePlan } from "./move-plan.mjs";
import { root, spec } from "./source.mjs";
import { rehearsalModules } from "./state-lab.mjs";

const { Miniflare, convertV4MiniflareOptions } = createRequire(join(root, "worker/package.json"))("miniflare");
const caller = `
  import { DurableObject } from "cloudflare:workers";
  export class Caller extends DurableObject {
    async invoke(input) {
      try {
        const result = await this.env.MOVE.command(input);
        result?.[Symbol.dispose]?.();
        return JSON.stringify({ result });
      } catch (error) { return JSON.stringify({ error: error.message }); }
    }
  }
  export default { fetch() { return new Response(null, { status: 404 }); } };
`;

function fixture(t, land) {
  const dir = mkdtempSync(join(root, "untracked/move-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const game = build(land, "local", null, null, dir);
  const { manifest, binding } = json(join(game, "receipt.json"));
  const venue = spec(land).name, core = "1".repeat(40);
  const entry = "./" + relative(root, join(game, "worker/src/service.js")).replaceAll("\\", "/");
  const secret = JSON.stringify({ active: "lab", keys: { lab: randomBytes(32).toString("base64") } });
  const plans = {};
  for (const from of ["core", "land"]) {
    const path = join(dir, from);
    const plan = movePlan({ stage: "local", land, release: manifest.version, core, from }, path);
    plans[from] = { ...plan, code: compile(join(path, "wrangler.json"), path) };
  }
  return async (from, route, run) => {
    const { config, settings, code } = plans[from];
    const base = { modulesRoot: root, compatibilityDate: config.compatibility_date };
    const bind = row => ({ name: row.service, entrypoint: row.entrypoint, props: row.props });
    const object = className => ({ className, useSQLite: true });
    const source = config.services[0].service;
    const workers = [{
      ...base, name: "caller", modules: rehearsalModules(caller),
      durableObjects: { DRIVER: object("Caller") }, serviceBindings: { MOVE: bind(settings.caller) }
    }, {
      ...base, name: config.name, modules: [{ path: join(root, "operator.js"), type: "ESModule", contents: code }],
      durableObjects: { DESK: object("MigrationDesk") }, r2Buckets: ["ARCHIVES"],
      serviceBindings: { STORES: bind(config.services[0]) }, bindings: { ...config.vars, BACKUP_KEYS: secret }
    }, {
      ...base, name: source, bindings: { ENVIRONMENT: "local", ...settings.core,
        ...(route === "land" ? binding.cutover : {}) },
      durableObjects: { GAMES: object("Core"),
        [binding.games.name]: { ...object("NativeGame"), scriptName: binding.games.script_name } },
      modules: rehearsalModules(`
        import { GameHost } from "./worker/src/game-host.js";
        import { transferable } from "./experiments/native-lands/state.js";
        import { rehearsal } from "./experiments/native-lands/state-fixture.js";
        import { gameNamespace } from "./worker/src/games.js";
        import { forgetGameAccounts } from "./worker/src/game-summaries.js";
        export { MigrationStores } from "./experiments/native-lands/move-stores.js";
        export class Core extends rehearsal(transferable(GameHost, "core")) {}
        export default { async fetch(req, env) {
          const name = ${JSON.stringify(venue)};
          const world = gameNamespace(env, name).getByName(name);
          if (req.method === "DELETE") {
            try { return Response.json(await forgetGameAccounts(env, 73, [], true) === 1); }
            catch { return Response.json(false); }
          }
          if (req.method === "POST") return Response.json((await world.fetch("https://fixture.invalid/game")).status);
          const data = await world.inspectWorld();
          data?.[Symbol.dispose]?.();
          return Response.json(data);
        } };
      `)
    }, {
      ...base, name: binding.games.script_name, bindings: settings.land, durableObjects: { GAMES: object("NativeGame") },
      modules: rehearsalModules(`
        import { rehearsal } from "./experiments/native-lands/state-fixture.js";
        import { NativeGame as Game } from ${JSON.stringify(entry)};
        export class NativeGame extends rehearsal(Game) {}
        export default { fetch() { return new Response(null, { status: 404 }); } };
      `)
    }];
    const mf = new Miniflare(convertV4MiniflareOptions({
      host: "127.0.0.1", port: 0, cf: false, telemetry: { enabled: false },
      resourcePersistencePath: join(dir, "storage"), workers
    }));
    try {
      const get = async (key, service, name) => {
        const ns = await mf.getDurableObjectNamespace(key, service);
        return ns.get(ns.idFromName(name));
      };
      const driver = await get("DRIVER", "caller", "caller");
      const api = await mf.getWorker(source);
      const move = async (action, digest, overrides) => {
        const row = JSON.parse(await driver.invoke({ ...config.vars.MOVE, action, digest, ...overrides }));
        if (row.error) throw Error(row.error);
        return row.result;
      };
      const routed = async (method = "GET") => (await api.fetch("https://local.invalid/game", { method })).json();
      const op = await mf.getWorker(config.name);
      assert.equal((await op.fetch("https://local.invalid/commit", { method: "POST" })).status, 404);
      await run({ move, routed, bucket: await mf.getR2Bucket("ARCHIVES", config.name),
        source: await get("GAMES", from === "core" ? source : binding.games.script_name, venue) });
    } finally { await mf.dispose(); }
  };
}

for (const land of ["valhodl", "dsb"]) test("contract: " + land + " private cutover preserves the only writable copy", async t => {
  const boot = fixture(t, land), keep = land === "valhodl";
  let hash, original;
  await boot("core", "core", async ({ move, routed, source, bucket }) => {
    await source.populate();
    original = await routed();
    await assert.rejects(move("drain", undefined, { land: "breakwater" }), /Unapproved/);
    await assert.rejects(move("drain", undefined, { release: "f".repeat(64) }), /Unapproved/);
    await assert.rejects(move("read"), /Unapproved/);
    const check = await move("measure");
    assert.equal(check.ready, true);
    assert.equal(check.core.owners, keep ? 0 : 2);
    assert.ok(check.core.bytes > 0);
    t.diagnostic(JSON.stringify({ land, bytes: check.core.bytes, owners: check.core.owners }));
    await move("drain");
    hash = (await move("backup")).digest;
    assert.equal((await move("backup")).digest, hash);
    const objects = (await bucket.list()).objects;
    assert.equal(objects.length, 1);
    const bytes = await (await bucket.get(objects[0].key)).arrayBuffer();
    assert.equal(Buffer.from(bytes).includes(Buffer.from(spec(land).name)), false);
    if (!keep) assert.equal(await routed("DELETE"), false);
    assert.equal((await move("restore", hash)).verified, hash);
  });
  await boot("core", "core", async ({ move, routed, bucket }) => {
    assert.equal((await move("verify", hash)).verified, hash);
    assert.equal((await move("commit", hash)).phase, "open");
    assert.equal((await move("commit", hash)).last, hash);
    assert.equal((await bucket.list()).objects.length, 0);
    assert.deepEqual(await routed(), { empty: true });
    assert.equal(await routed("POST"), 503);
  });
  await boot("core", "land", async ({ move, routed }) => {
    await assert.rejects(move("drain"), /Wrong migration route/);
    assert.deepEqual(await routed(), original);
  });
  await boot("land", "land", async ({ move, routed, source }) => {
    assert.ok(keep ? await source.change() : await routed("DELETE"));
    await move("drain");
    const next = (await move("backup")).digest;
    assert.notEqual(hash, next);
    await assert.rejects(move("restore", hash), /Stale/);
    await move("restore", next);
    await move("commit", next);
  });
  await boot("core", "core", async ({ move, routed }) => {
    const after = await routed();
    assert.equal(keep ? after.boats : after.companions, 1);
    if (!keep) assert.equal(after.owners, 1);
    assert.equal((await move("status")).land.phase, "retired");
  });
});
