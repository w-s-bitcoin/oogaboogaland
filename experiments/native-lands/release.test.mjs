import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { gunzipSync } from "node:zlib";
import "../../worker/test/cloudflare-host.mjs";
import { routeFixture } from "../../worker/test/routes.mjs";
import { packageSource } from "./package.mjs";
import { github } from "./github-fixture.mjs";
import { candidate, pinPath, prepare, read, root, seed, spec, write } from "./source.mjs";
import { bundle, retain } from "./build.mjs";
import { local } from "./local.mjs";
import { nativeAsset } from "./gateway.js";
import { forgetGameAccounts } from "../../worker/src/game-summaries.js";

const { withLands, ValhodlRecords, RescueAdmission, LandOperations } = await import("./bindings.js");
const core = withLands(routeFixture().worker);
const site = "https://native.test";
test("contract: private operator reports isolate an unreachable service and cannot choose arbitrary namespaces", async () => {
  const names = [];
  const binding = id => ({ getByName(name) {
    names.push(name);
    return { operate: async command => {
      assert.equal(command.land, id);
      if (id === "dsb") throw Error("Offline");
      return { land: id, available: true };
    } };
  } });
  const env = {
    LAND_OPS_STAGE: "local", LAND_TRAVEL: "1", LAND_TRAVEL_CATALOG: { releases: [{ id: "breakwater", managed: true }] },
    VALHODL_GAMES: binding("valhodl"), DSB_GAMES: binding("dsb"), LAND_BREAKWATER_ROOM: binding("breakwater")
  };
  const operator = land => new LandOperations({ props: { stage: "local", land } }, env);
  const rows = await Promise.all(["valhodl", "dsb", "breakwater"].map(id => operator(id).health(id, "local")));
  assert.deepEqual(names, ["keep:keep:v1", "dsb-rescue:dsb:v1", "breakwater"]);
  assert.deepEqual(rows.map(r => r.available), [true, false, true]);
  assert.equal(rows[0].routed, false);
  assert.equal(rows[2].routed, true);
  assert.equal(rows[1].reason, "unreachable");
  const stop = { stage: "local", action: "stop", land: "island" };
  await assert.rejects(operator("island").command(stop), /Unknown/);
  await assert.rejects(operator("valhodl").command({ ...stop, land: "dsb" }), /binding/);
  await assert.rejects(new LandOperations({}, env).command({ ...stop, land: "valhodl" }), /binding/);
  assert.equal(names.length, 3);
});
const temp = t => {
  const dir = mkdtempSync(join(root, "untracked/native-check-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const json = path => JSON.parse(readFileSync(path, "utf8"));
const credentials = { appId: 9, slug: "obl-lands", jwt: "fixture", repository: "owner/native",
  ownerId: 73, tag: "v1", repositoryId: 41 };
const commit = "a".repeat(40);

for (const land of ["valhodl", "dsb"]) {
  test("contract: " + land + " owner tag to review, immutable scene pair and single-land rollback", async t => {
    const dir = temp(t), plan = spec(land), path = plan.paths.find(p => p.endsWith(".css"));
    const owner = seed(land, join(dir, "owner"));
    const before = packageSource(owner, commit);
    const migration = await candidate(land, credentials, github(before).request);
    const initial = prepare(migration, join(dir, "initial"), dir);
    assert.deepEqual(migration.changes, []);
    const changed = seed(land, join(dir, "server-only"));
    appendFileSync(join(changed, plan.server[0]), "\n// game update\n");
    const server = await candidate(land, credentials, github(packageSource(changed, commit)).request);
    assert.throws(() => prepare(server, join(dir, "premature"), dir), /game service unchanged/);
    appendFileSync(join(owner, path), "\n.fixture { color: red }\n");
    const data = packageSource(owner, commit), api = github(data);
    const review = await candidate(land, credentials, api.request);
    assert.deepEqual(review.changes, [path]);
    assert.throws(() => prepare(review, join(dir, "review"), dir), /native client unchanged/);
    const staged = prepare(review, join(dir, "review"), join(initial, "tree"));
    assert.equal(json(join(staged, "tree", pinPath(land))).source, review.pin.source);
    assert.ok(!existsSync(join(staged, "tree/package.mjs")));
    api.tree[0].sha = "b".repeat(40);
    await assert.rejects(candidate(land, credentials, api.request), /tagged file/);
    await assert.rejects(candidate(land, { ...credentials, repositoryId: 42 }, api.request), /Repository changed/);

    const original = bundle(plan, JSON.parse(gunzipSync(before)).files);
    const update = bundle(plan, review.files);
    assert.notEqual(original.manifest.version, update.manifest.version);
    assert.notEqual(original.manifest.client, update.manifest.client);
    assert.equal(update.manifest.source, review.pin.source);
    const service = version => {
      const files = new Map([["current.json", JSON.stringify(version.manifest)]]);
      for (const [ext, field] of [["js", "script"], ["css", "style"]]) {
        const name = version.manifest.version + "/scene." + ext;
        files.set(name, version[field]);
      }
      return { fetch: async req => {
        assert.equal(req.headers.has("cookie"), false);
        assert.equal(req.headers.has("authorization"), false);
        const file = new URL(req.url).pathname.slice(1);
        return new Response(files.get(file), { status: files.has(file) ? 200 : 404, headers: { "set-cookie": "ignored=true" } });
      }, files };
    };
    const a = service(original), b = service(update), old = join(dir, "previous"), next = join(dir, "next");
    for (const [name, value] of a.files) write(old, "public/" + name, value);
    retain(next, old, update.manifest);
    const previous = original.manifest.version + "/scene.js";
    assert.equal(readFileSync(join(next, "public", previous), "utf8"), original.script);
    const key = land.toUpperCase() + "_ASSETS", env = { [key]: a };
    const get = file => core.fetch(new Request(site + "/api/native-lands/" + land + "/" + file,
      { headers: { cookie: "private", authorization: "private" } }), env, {});
    for (const release of [a, b, a]) {
      env[key] = release;
      const response = await get("current.json");
      assert.equal(response.headers.get("cache-control"), "no-store");
      assert.equal(response.headers.has("set-cookie"), false);
      const pin = await response.json();
      assert.equal(pin.version, (release === a ? original : update).manifest.version);
      for (const [ext, field] of [["js", "script"], ["css", "style"]]) {
        const asset = await get(pin.version + "/scene." + ext);
        assert.equal(asset.status, 200);
        assert.match(asset.headers.get("cache-control"), /immutable/);
        assert.equal("sha256-" + createHash("sha256").update(await asset.text()).digest("base64"), pin[field]);
      }
    }
  });
}

for (const same of [true, false]) test("rule: retry preserves the page and loads " +
  (same ? "the existing native UI and terrain" : "a separately approved new client"), async () => {
  const pin = { api: 1, version: "a".repeat(64), client: "b".repeat(64), script: "sha256-" + "A".repeat(43) + "=", style: "sha256-" + "B".repeat(43) + "=" };
  const scripts = { "keep-scene": "/js/keep.js", dsb: "/js/dsb.js" };
  const styles = { "keep-scene": "/css/keep.css", dsb: "/css/dsb.css" };
  const links = [], BL = { deferredScripts: { ...scripts }, deferredStyles: { ...styles }, pokerReef: {}, keepGeometry: { key: "old" }, voice: {}, hud: {} };
  const { voice, hud, keepGeometry } = BL;
  const client = same ? pin.client : "c".repeat(64);
  let offline = true;
  const document = {
    documentElement: { dataset: { nativeLands: "valhodl,dsb", nativeDsb: client, nativeValhodl: client } },
    createElement: tag => ({ tag, remove() {} }),
    head: { appendChild(el) {
      links.push(el);
      if (el.tag === "script") BL.deferred.scene(el.src.includes("/dsb") ? "dsb" : "keep", { enter() {} });
      queueMicrotask(() => el.onload());
    } }
  };
  runInNewContext(read("src/js/deferred.js"), { window: { BL }, document, AbortSignal, setTimeout, clearTimeout,
    fetch: async path => {
      const land = path.split("/")[3];
      if (land === "valhodl" && offline) return new Response(null, { status: 503 });
      return Response.json({ ...pin, land });
    }
  });
  BL.deferred.scene("keep", null, false, "keep-scene");
  BL.deferred.scene("dsb", null, false, "dsb");
  await assert.rejects(BL.deferred.load("keep-scene"), /unavailable/);
  const first = BL.deferred.load("dsb");
  assert.equal(first, BL.deferred.load("dsb"));
  await first;
  offline = false;
  await BL.deferred.load("keep-scene");
  assert.equal(BL.deferred.pending, 0);
  assert.equal(BL.keepGeometry, same ? keepGeometry : null);
  assert.equal(BL.voice, voice);
  assert.equal(BL.hud, hud);
  const keep = BL.deferred.landHealth("keep");
  assert.equal(keep, BL.deferred.landHealth("keephalls"));
  assert.equal(keep, "/api/native-lands/valhodl/" + pin.version + "/health");
  assert.equal(BL.deferred.landHealth("dsb"), "/api/native-lands/dsb/" + pin.version + "/health");
  const visit = new AbortController();
  assert.equal(BL.deferred.admitLand("keep", "keephalls", visit.signal), null);
  await assert.rejects(BL.deferred.admitLand("bifrost", "keep", visit.signal), /unavailable/);
  let exits = 0;
  BL.deferred.watchLand(keep, visit.signal, () => exits++);
  BL.deferred.landStopped("dsb-rescue");
  assert.equal(exits, 0);
  BL.deferred.landStopped("keep");
  visit.abort();
  BL.deferred.landStopped("keep");
  assert.equal(exits, 1);
  assert.equal(links.length, 4);
  if (same) {
    assert.deepEqual(links.map(el => el.src || el.href).sort(), [...Object.values(scripts), ...Object.values(styles)].sort());
    return;
  }
  for (const el of links) {
    assert.ok((el.src || el.href).includes("/" + pin.version + "/scene."));
    assert.equal(el.integrity, el.src ? pin.script : pin.style);
  }
});

test("contract: Core keeps admission, voice routing and erasure while the two services fail independently", async () => {
  const account = { id: 73, login: "ooga-dev", banned_at: null, token_hash: "fixture", created_at: 1, expires_at: 4102444800, last_used_at: 4102444800 };
  const calls = [];
  const ns = label => ({ idFromName: name => name, get: name => ({
    fetch: async request => { calls.push({ label, name, request }); return new Response(label); },
    forgetAccount: async (key, id) => { calls.push({ label, key, id }); return true; }
  }) });
  const env = {
    SITE_ORIGIN: site, DB: { prepare: () => ({ bind: () => ({ first: async () => account }) }) },
    GAMES: ns("core"), VALHODL_GAMES: ns("valhodl"), DSB_GAMES: ns("dsb"), DSB_RESCUE: "1",
    ROOM: { getByName: name => ns("room").get(name) },
    VALHODL_ASSETS: { fetch: async () => { throw Error("offline"); } },
    DSB_ASSETS: { fetch: async () => new Response("dsb") }
  };
  const send = path => core.fetch(new Request(site + path, { headers: { origin: site, cookie: "__Host-obl_session=fixture",
    upgrade: "websocket", "x-game-name": "wrong", "x-player-id": "99", authorization: "private" } }), env, {});
  assert.equal(await (await send("/game/keep/keep")).text(), "core");
  env.VALHODL_CUTOVER = "keep:keep:v1";
  env.DSB_CUTOVER = "dsb-rescue:dsb:v1";
  for (const [route, land] of [["keep/keep", "valhodl"], ["dsb-rescue/dsb", "dsb"]]) {
    assert.equal(await (await send("/game/" + route)).text(), land);
    const { request, name } = calls.at(-1);
    assert.equal(name, spec(land).name);
    assert.equal(request.headers.get("x-player-id"), "73");
    assert.equal(request.headers.get("x-game-name"), name);
    assert.equal(request.headers.has("x-game-session"), land === "dsb");
    assert.ok(!request.headers.has("cookie") && !request.headers.has("authorization"));
  }
  await forgetGameAccounts(env, 73, [], true);
  assert.deepEqual(calls.at(-1), { label: "dsb", key: "dsb-rescue:dsb:v1", id: 73 });
  env.VALHODL_GAMES = { idFromName: name => name, get: () => ({ fetch: async () => { throw Error("offline"); } }) };
  assert.equal((await send("/game/keep/keep")).status, 503);
  assert.equal((await send("/api/native-lands/valhodl/current.json")).status, 503);
  assert.equal(await (await send("/api/native-lands/dsb/current.json")).text(), "dsb");
  assert.equal(await (await send("/game/dsb-rescue/dsb")).text(), "dsb");
  assert.equal(await (await send("/game/island/crew")).text(), "core");
  const voice = await core.fetch(new Request(site + "/api/voice/leave", { method: "POST",
    headers: { origin: site, cookie: "__Host-obl_session=fixture", "x-room-token": "fixture" } }), env, {});
  assert.equal(voice.status, 200);
  assert.equal(calls.at(-1).name, "island");
  assert.equal((await nativeAsset(new Request(site + "/api/native-lands/dsb/private.json"), env)).status, 404);
  delete env.DSB_GAMES;
  assert.equal((await send("/game/dsb-rescue/dsb")).status, 503);
  await assert.rejects(forgetGameAccounts(env, 73, [], true), /not cleared/);
});

test("contract: scoped Worker restarts preserve Valhodl ships and DSB ownership and only Core sees the database", async t => {
  const dirs = local(temp(t));
  const player = { id: 73, login: "ooga-dev", display: "Ooga" };
  const db = { prepare: sql => ({ bind: (...args) => ({ first: async () =>
    sql.includes("FROM sessions") && args[0] === "current" && args[1] === player.id ? { valid: 1 } : null }) }) };
  const records = new ValhodlRecords({}, { DB: db }), admission = new RescueAdmission({}, { DB: db });
  assert.ok(await records.progress(player.id));
  const { WebSocketRequestResponsePair } = await import("cloudflare:workers");
  const prior = globalThis.WebSocketRequestResponsePair;
  globalThis.WebSocketRequestResponsePair = WebSocketRequestResponsePair;
  t.after(() => { globalThis.WebSocketRequestResponsePair = prior; });
  for (const land of ["dsb", "valhodl"]) {
    const valhodl = land === "valhodl", dir = dirs[land], name = spec(land).name;
    const { NativeGame } = await import(join(dir, "worker/src/service.js"));
    const env = valhodl ? { VALHODL_RECORDS: records } : { DSB_ADMISSION: admission };
    const config = json(join(dir, "wrangler.json"));
    assert.equal(config.services[0].binding, Object.keys(env)[0]);
    assert.ok(!config.workers_dev && !config.preview_urls && !config.d1_databases && !config.routes);
    const rows = new Map();
    let ready;
    const ctx = { setWebSocketAutoResponse() {}, getWebSockets: () => [], blockConcurrencyWhile: run => { ready = run(); },
      storage: { get: key => structuredClone(rows.get(key)), getAlarm: () => null, setAlarm() {}, delete: key => rows.delete(key),
        put: (key, data) => {
          for (const [k, v] of Object.entries(typeof key === "string" ? { [key]: data } : key)) rows.set(k, structuredClone(v));
        } } };
    const start = async () => {
      const host = new NativeGame(ctx, env);
      await ready;
      assert.equal(host.bind(spec(valhodl ? "dsb" : "valhodl").name), false);
      assert.equal(host.bind(name), true);
      return host;
    };
    const first = await start(), now = Date.now();
    if (valhodl) {
      first.game.join(player, now);
      first.game.message(player, first.kind.parse({ t: "ship", k: "small", x: 20, z: 0, yaw: 0, v: 0, hp: 3, sink: -1, helm: 1 }), now);
      assert.equal(await first.save(now), true);
    } else {
      assert.equal(await first.kind.admit(env, player.id, "current"), true);
      assert.equal(await first.kind.admit(env, player.id, "expired"), false);
      await first.save(now, [[player.id, { dog: null, sequence: 4, command: "", result: null, scooped: 7, migrated: true }]]);
    }
    assert.equal(rows.get("game").name, name);
    const again = await start();
    if (valhodl) {
      assert.deepEqual(again.game.state().ships[0].slice(0, 3), [player.id, "small", 20]);
    } else {
      const rejoined = Date.now();
      again.game.join(player, rejoined, rows.get("account:73"));
      assert.equal(again.game.stateFor(player, rejoined).owner.scooped, 7);
      again.game.leave(player, rejoined);
      assert.equal(await again.forgetAccount(name, player.id), true);
      assert.equal(rows.has("account:73"), false);
    }
  }
});
