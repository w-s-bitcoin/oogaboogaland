// Local workerd instances with independent namespaces. Only this test wrapper
// injects players. The shipped entry point has no HTTP operator or join route.
import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { buildManaged } from "../land-host/managed.mjs";
import { operatorLab } from "../land-ops/lab.mjs";
import { busyMonth, reading } from "../land-ops/meter.mjs";
import { zeroUsage } from "../../scripts/phase-budget.mjs";
import { digest } from "../player-sdk/package.mjs";
import { localSites, landOrigin } from "../player-sdk/land-server.mjs";
import { Budget } from "../../worker/src/land-operations.js";
import { compile } from "./artifact.mjs";
import { build } from "./build.mjs";
import { root, read, spec, write } from "./source.mjs";

const { Miniflare, convertV4MiniflareOptions } = createRequire(join(root, "worker/package.json"))("miniflare");
const json = file => JSON.parse(readFileSync(file, "utf8"));
const lands = ["breakwater", "valhodl", "dsb"];
const source = process.env.BREAKWATER_HOST;
const temp = t => {
  const dir = mkdtempSync(join(root, "untracked/land-isolation-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};

function fixture(tmp) {
  if (source) return resolve(source);
  const sites = localSites(8270), id = "breakwater", body = "<title>Breakwater offline fixture</title>";
  const file = "land-" + id + "-" + digest(body) + ".html";
  write(tmp, "games/" + file, body);
  write(tmp, "games/releases.json", { sites, releases: [{ id, file, origin: landOrigin(sites, id) }] });
  return tmp;
}

function prepare(t, land, operations = false) {
  const tmp = temp(t), native = land !== "breakwater";
  const dir = native ? build(land, "local", null, null, tmp) : join(tmp, "room");
  const target = !native && fixture(tmp);
  const receipt = native ? json(join(dir, "receipt.json")) : buildManaged(target, land, "local", dir);
  const version = native ? receipt.manifest.version : receipt.version;
  const config = json(join(dir, "wrangler.json"));
  assert.equal(config.limits.cpu_ms, 50);
  assert.equal(config.workers_dev, false);
  assert.equal(config.preview_urls, false);
  assert.equal(config.d1_databases, undefined);
  const bundle = compile(join(dir, "wrangler.json"), tmp);
  const { name: binding, class_name: kind } = config.durable_objects.bindings[0];
  const venue = native ? spec(land).name : land;
  const route = native ? "https://native.internal/current.json" : receipt.origin + "/" + receipt.file;
  const mod = (path, contents = read(path)) => ({ type: "ESModule", path: join(root, path), contents });
  const entry = [
    'import service, { ' + kind + ' as Base } from "./service.js";',
    'import { rehearsal } from "./experiments/native-lands/state-fixture.js";',
    'export class ' + kind + ' extends ' + (native ? "rehearsal(Base)" : "Base") + ' {',
    '  constructor(ctx,env) { super(ctx,{ ...env, DSB_ADMISSION:{ admit:(id,hash)=>hash==="test" }, LAND_SESSIONS:{ check:rows=>rows.map(()=>true) } }); }',
    '  async attempt(cmd) { try { return await this.operate(cmd); } catch(e) { return { error:e.message }; } }',
    '}',
    'export default service;'
  ].join("\n");
  const core = [
    'export default { fetch(req,env,ctx) {',
    '  const url = new URL(req.url);',
    operations && !native ? '  if (url.pathname === "/fixture-package") return env.PACKAGE_SERVICE.fetch(' +
      JSON.stringify(route) + ', { headers: { "Sec-Fetch-Dest": "iframe" } });' : "",
    '  if (url.pathname === "/fixture-join") {',
    '    const id = url.searchParams.get("id");',
    '    const fields = ' + (native ? '{"x-game-name":' + JSON.stringify(venue) + ',"x-player-id":id,"x-player-login":"test"+id,"x-player-contributor":"1","x-game-session":"test"}' :
      '{"x-land-owner":id,"x-land-handle":"test"+id,"x-land-session":"test","x-land-voice":"1","x-land-release":' + JSON.stringify(version) + '}') + ';',
    '    return env.' + binding + '.getByName(' + JSON.stringify(venue) + ').fetch("https://room.internal/join",{headers:{upgrade:"websocket",...fields}});',
    '  }',
    '  return new Response(null,{status:404});',
    '} };'
  ].join("\n");
  const targetGame = { className: kind, scriptName: config.name, useSQLite: true };
  const lab = operations && operatorLab(tmp, land, venue, targetGame, mod);
  const start = async () => {
    const mf = new Miniflare(convertV4MiniflareOptions({
      host: "127.0.0.1", port: 0,
      cf: false, telemetry: { enabled: false }, resourcePersistencePath: join(tmp, "storage"),
      // Only Core routes upgrades. Static assets and the game use separate
      // bindings exactly as they do when the land is a private service.
      workers: [{
        name: "fixture-core", compatibilityDate: config.compatibility_date,
        ...(operations && !native ? { serviceBindings: { PACKAGE_SERVICE: config.name } } : {}),
        durableObjects: { [binding]: targetGame },
        modulesRoot: root, modules: [mod("local-core.js", core)]
      }, {
        name: config.name, compatibilityDate: config.compatibility_date,
        ...(native ? { assets: { ...config.assets, directory: join(dir, "public"),
          routerConfig: { has_user_worker: true } } } : { r2Buckets: ["PACKAGE"] }),
        durableObjects: { [binding]: { className: kind, useSQLite: true } }, modulesRoot: root,
        modules: [mod("local-check.js", entry), mod("service.js", bundle), mod("experiments/native-lands/state-fixture.js"),
          mod("experiments/native-lands/state.js")]
      }, ...(lab ? lab.workers : [])]
    }));
    let disposed = false;
    const stop = async () => { if (!disposed) { disposed = true; await mf.dispose(); } };
    t.after(stop);
    const ns = await mf.getDurableObjectNamespace(binding, config.name);
    const game = ns.get(ns.idFromName(venue));
    const bucket = !native && await mf.getR2Bucket("PACKAGE", config.name);
    const upload = async () => bucket.put(receipt.file, readFileSync(join(target, "games", receipt.file)), { sha256: version });
    const origin = await mf.ready;
    // Observe real close frames at the loopback client. dispatchFetch gives a
    // synthetic WebSocketPair, useful for inspecting refused HTTP upgrades.
    const playerURL = id => "ws://" + origin.host + "/fixture-join?id=" + id;
    const joinPlayer = id => mf.dispatchFetch("https://fixture.test/fixture-join?id=" + id,
      { headers: { upgrade: "websocket", ...(native ? {} : { "sec-websocket-protocol": "obl.land.v1" }) } });
    const status = () => game.operate({ action: "status" });
    const change = async (action, fields = {}) => game.attempt({ land, release: version,
      revision: (await status()).revision, action, ...fields });
    const service = await mf.getWorker(config.name);
    const asset = (url = route, method = "GET") => lab && !native && method === "GET" && url === route ?
      fetch(new URL("/fixture-package", origin)) : service.fetch(url, { method, headers: { "Sec-Fetch-Dest": "iframe" } });
    return { native, version, route, land, game, status, change, playerURL, joinPlayer, upload, asset, stop, start,
      operations: lab && await lab.connect(mf),
      health: () => native ? asset("https://native.internal/" + version + "/health").then(r => r.status) :
        game.reserve("probe", version) };
  };
  return start;
}

function event(ws, name, accepts = () => true, label = name) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.removeEventListener(name, handle);
      reject(Error("Missing " + label + " on " + ws.url + " (readyState " + ws.readyState + ")"));
    }, 6000);
    const handle = e => {
      if (!accepts(e)) return;
      clearTimeout(timer);
      ws.removeEventListener(name, handle);
      resolve(e);
    };
    ws.addEventListener(name, handle);
  });
}

// Use the page's actual heartbeat and shutdown handlers on each native
// connection. Only redirect its URL to the synthetic account's Core route.
async function enter(host, id) {
  const player = { id, exits: [] };
  if (host.native) {
    const [kind, venue] = spec(host.land).name.split(":");
    const window = new EventTarget();
    window.BL = { deferred: { landStopped: name => player.exits.push(name) } };
    class LocalSocket extends WebSocket {
      constructor(url) {
        assert.equal(url, "ws://fixture.test/game/" + kind + "/" + venue);
        super(host.playerURL(id));
        player.ws = this;
      }
    }
    runInNewContext(read("src/js/game-wire.js") + "\n" + read("src/js/game-net.js"), {
      window, location: new URL("http://fixture.test"), WebSocket: LocalSocket,
      setInterval, clearInterval, setTimeout, clearTimeout
    });
    player.kind = kind;
    player.link = window.BL.gameNet.open(kind, venue);
  } else player.ws = new WebSocket(host.playerURL(id), ["obl.land.v1"]);
  const { ws } = player;
  try {
    const [, first] = await Promise.all([
      event(ws, "open"), event(ws, "message", e => e.data !== "pong", "greeting"),
      host.native && event(ws, "message", e => e.data === "pong", "initial heartbeat")
    ]);
    assert.equal(ws.readyState, WebSocket.OPEN);
    const packet = JSON.parse(first.data);
    assert.equal(host.native ? packet.t : packet.type, host.native ? "welcome" : "roster");
    if (!host.native) player.seat = packet.self;
    if (host.native) {
      assert.equal(player.link.id, id);
      assert.equal(player.link.state, "live");
    }
    return player;
  } catch (error) {
    player.link?.close();
    ws.close();
    throw error;
  }
}

async function stopped({ ws, link, exits, kind, id }) {
  assert.equal(ws.readyState, WebSocket.OPEN);
  const [end] = await Promise.all([
    event(ws, "close"),
    link && event(ws, "message", e => {
      if (typeof e.data !== "string" || e.data === "pong") return false;
      const m = JSON.parse(e.data);
      return m.t === "kick" && m.reason === "land offline";
    }, "shutdown notice")
  ]);
  assert.equal(end.code, 4013, "Player " + id);
  assert.equal(end.wasClean, true);
  assert.equal(ws.readyState, WebSocket.CLOSED);
  if (link) {
    assert.equal(link.state, "refused");
    assert.equal(link.refused, "land offline");
    assert.deepEqual(exits, [kind]);
  }
}

test("contract: three live services isolate capacity, drains and shutdown", { timeout: 150000 }, async t => {
  const live = [];
  t.after(() => {
    for (const host of live) for (const player of host.players || []) {
      player.link?.close();
      player.ws.close();
    }
  });
  for (const land of lands) {
    const host = await prepare(t, land)();
    live.push(host);
    const { game, native, asset, change, joinPlayer, status } = host;
    if (native) await game.populate();
    else await host.upload();
    const response = await asset();
    assert.equal(response.status, 200, land + " asset" + (response.ok ? "" : " " + (await response.text()).slice(0, 200)));
    if (native) assert.equal((await response.json()).version, host.version);
    else {
      assert.match(response.headers.get("content-security-policy"), /sandbox allow-scripts/);
      const bytes = await response.arrayBuffer();
      assert.equal(digest(new Uint8Array(bytes)), host.version);
      t.diagnostic("Breakwater served " + bytes.byteLength + " verified bytes");
    }
    assert.equal((await asset(new URL("/operate", host.route).href, "POST")).status, 404);
    const limits = { seats: 2 };
    if (!native) limits.voice = 1;
    assert.equal((await change("limits", { limits })).revision, 1);
    assert.match((await change("stop", { revision: 0 })).error, /Stale/);
    assert.match((await change("limits", { limits: { seats: 400 } })).error, /Invalid/);
    host.players = [];
    for (const id of [101,102]) {
      host.players.push(await enter(host, id));
      t.diagnostic(land + " connected " + id);
    }
    assert.equal((await joinPlayer(103)).status, 429);
    assert.equal((await status()).players, 2);
    assert.match((await change("limits", { limits: { seats: 1 } })).error, /Drain/);
    if (!native) {
      const [{ ws: one }, { ws: two }] = host.players;
      const listen = JSON.stringify({ voice: "listen", peers: [], radius: 6 });
      const joined = event(one, "message", e => JSON.parse(e.data).players?.some(p => p.listening));
      one.send(listen);
      await joined;
      const full = event(two, "message", e => JSON.parse(e.data).type === "voice-full");
      two.send(listen);
      await full;
      assert.equal((await status()).voice, 1);
      assert.equal((await status()).players, 2);
    }
    assert.equal((await change("drain")).admitting, false);
    assert.equal((await asset()).status, 503);
    assert.equal(await host.health(), 204);
    assert.equal((await status()).players, 2);
    assert.equal((await change("resume")).mode, "open");
  }

  for (const host of live) await t.test(host.land + " emergency shutdown with two players", async sub => {
    const { change, asset } = host;
    const peers = live.filter(p => p !== host);
    assert.equal(host.players.length, 2);
    const start = performance.now();
    const closed = host.players.map(stopped);
    const [result] = await Promise.all([change("stop"), ...closed]);
    assert.equal(result.players, 0);
    sub.diagnostic("Both clients closed cleanly with 4013 in " + Math.round(performance.now() - start) + " ms");
    for (const player of host.players) player.link?.close();
    host.players = [];
    assert.equal(await host.health(), 410);
    assert.equal((await host.joinPlayer(103)).status, 410);
    assert.equal((await asset()).status, 410);
    for (const other of peers) {
      assert.equal(await other.health(), 204);
      for (const player of other.players) assert.equal(player.ws.readyState, WebSocket.OPEN);
      assert.equal((await other.status()).players, other.players.length);
      assert.equal((await other.asset(other.route, "HEAD")).status, 200);
    }
    assert.equal((await change("resume")).available, true);
    for (const id of [101,102]) host.players.push(await enter(host, id));
    assert.equal((await host.status()).players, 2);
  });
});

for (const land of lands) {
  test("contract: " + land + " bandwidth and revocation survive service replacement", async t => {
    const host = await prepare(t, land)();
    const { change, status, game, asset, version } = host;
    if (host.native) await game.populate();
    assert.equal((await change("limits", { limits: { assetBytes: 0 } })).mode, "open");
    assert.equal((await asset()).status, 429, land + " bandwidth cap");
    assert.ok((await status()).usage.until > Date.now());
    assert.equal((await change("revoke", { version })).mode, "stop");
    assert.match((await change("resume")).error, /different reviewed release/);
    const key = land === "valhodl" ? "boats" : "companions";
    // Miniflare RPC objects expire with their runtime. Capture the count now.
    const before = host.native && (await game.inspectWorld())[key];
    await host.stop();
    const restarted = await host.start();
    assert.equal(await restarted.health(), 410);
    assert.deepEqual((await restarted.status()).revoked, [version]);
    if (host.native) {
      const after = await restarted.game.inspectWorld();
      assert.equal(after[key], 2);
      assert.equal(before, after[key]);
    }
    await restarted.stop();
  });
}

// Short full-room sample. Measure accepted game messages and actual fan-out,
// without a browser per socket or a connection to a live media provider.
async function traffic(host, players) {
  const { land } = host;
  const pose = Array(31).fill(0), silence = new Uint8Array(641);
  if (!host.native) for (const player of players)
    player.ws.send(JSON.stringify({ voice: "talk", radius: 6, peers: players.filter(p => p !== player).map(p => p.seat) }));
  const before = (await host.operations.report()).status.period;
  const start = performance.now();
  for (let tick = 0; tick < 80; tick++) {
    for (const { ws, id } of players) {
      if (land === "breakwater") {
        pose[0] = (id % 8) * .25;
        pose[2] = tick / 80;
        ws.send(JSON.stringify(pose));
        ws.send(silence);
      } else if (land === "valhodl" && tick % 4 === 0) {
        ws.send(JSON.stringify({ t: "pos", x: id % 5, y: 0, z: tick / 10 }));
      } else if (land === "dsb" && tick % 20 === 0) {
        ws.send(JSON.stringify({ t: "zone", zone: "dsb-outside" }));
      }
    }
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  const elapsed = performance.now() - start;
  const { period, players: count, dropped, errors, voice } = (await host.operations.report()).status;
  assert.equal(count, players.length);
  if (!host.native) assert.equal(voice, count);
  assert.equal(dropped, 0);
  assert.equal(errors, 0);
  const messages = period.messages - before.messages, bytes = period.wireBytes - before.wireBytes;
  assert.ok(messages >= count * 4 && bytes > 0);
  return { land, players: count, elapsedMs: Math.round(elapsed), messages, bytes, drops: dropped };
}

for (const land of lands) test("contract: " + land + " private operations at capacity and encrypted recovery",
  { timeout: 120000 }, async t => {
    const host = await prepare(t, land, true)();
    const { call, report, sample, bucket, worker } = host.operations;
    if (host.native) await host.game.populate();
    else await host.upload();
    const first = (await report()).status;
    assert.equal(first.routed, true);
    assert.equal(first.release, host.version);
    const ref = { land, stage: "local", revision: first.revision, release: first.release };
    const manage = (action, extra) => call("Manager", "change", { ...ref, action, ...extra });
    const spend = otherMicros => call("Meter", "record", reading({ ...first, ...ref },
      { stage: ref.stage, land, month: first.period.month, measuredAt: Date.now(), usage: { ...zeroUsage(), otherMicros } }));
    assert.equal((await worker.fetch("https://private.invalid/admin", { method: "POST" })).status, 404);
    await assert.rejects(call("Observer", "change", { ...ref, action: "stop" }));
    await assert.rejects(manage("spend"));
    await assert.rejects(manage("stop", { stage: "production" }));
    await assert.rejects(manage("stop", { land: "unknown" }));
    const updated = await manage("monthly", { limits: { spentMicros: 1000000, requests: 5000, joins: 250 } });
    await assert.rejects(manage("drain"));
    ref.revision = updated.revision;
    await spend(810000);
    await assert.rejects(spend(100));
    const atRisk = await sample();
    assert.deepEqual(atRisk.alerts, ["spentMicros-warning"]);
    assert.ok(atRisk.archive);
    await sample();
    const history = await report();
    assert.equal(history.pending, 0);
    assert.equal(history.events.filter(e => e.action === "alerts").length, 1);
    assert.doesNotMatch(JSON.stringify(history), /account:|test73|adopted:|Sun|Rain/);
    const players = [];
    // Keep all full package reads and the refusal in one real minute window.
    if (source && !host.native && Date.now() % 60000 > 45000)
      await new Promise(resolve => setTimeout(resolve, 60010 - Date.now() % 60000));
    try {
      const response = await host.asset();
      assert.equal(response.status, 200);
      const countBytes = async file => {
        let count = 0;
        for await (const chunk of file.body) count += chunk.byteLength;
        return count;
      };
      const bytes = await countBytes(response);
      if (!host.native) {
        const downloads = Math.floor(first.limits.assetBytes / bytes);
        t.diagnostic("Breakwater " + bytes + " bytes, " + downloads + " complete downloads per minute");
        if (source) {
          assert.ok(downloads >= 1 && downloads <= 64, "Use a full Breakwater package for the transfer exercise");
          for (let i = 1; i < downloads; i++) {
            const file = await host.asset();
            assert.equal(file.status, 200);
            assert.equal(await countBytes(file), bytes);
          }
          assert.equal((await report()).status.period.assetBytes, downloads * bytes);
        }
      }
      for (let i = 0; i < first.limits.seats; i++) players.push(await enter(host, 200 + i));
      assert.equal((await host.joinPlayer(999)).status, 429);
      const archive = (await call("Recovery", "backup", ref)).archive;
      const verify = () => call("Recovery", "verify", { ...ref, id: archive.id, digest: archive.digest });
      const restored = await verify();
      assert.equal(restored.saved, host.native);
      assert.equal(restored.owners, land === "dsb" ? 2 : 0);
      assert.equal(restored.policy.monthly.spentMicros, 1000000);
      assert.ok((await sample()).alerts.includes("full"));
      const load = await traffic(host, players);
      t.diagnostic(JSON.stringify({ ...load, busyMonthObjectUsd: busyMonth(load) }));
      if (!host.native && source) assert.equal((await host.asset()).status, 429);
      if (land === "dsb") {
        assert.equal(await host.game.forgetAccount(spec(land).name, 73), true);
        await assert.rejects(verify());
        const fresh = (await sample()).archive;
        assert.ok(fresh);
        assert.equal(await bucket.head("local/dsb/" + archive.id), null);
        const copy = await call("Recovery", "verify", { ...ref, id: fresh.id, digest: fresh.digest });
        assert.equal(copy.owners, 1);
      }
      const ends = players.map(stopped);
      const [blocked] = await Promise.all([spend(1000000), ...ends]);
      assert.equal(blocked.available, false);
      assert.equal(await host.health(), 410);
      assert.ok((await sample()).alerts.includes("spentMicros-limit"));
    } finally {
      for (const player of players) { player.link?.close(); player.ws.close(); }
    }
    await host.stop();
    const next = await host.start();
    const saved = await next.operations.report();
    assert.equal(saved.status.available, false);
    assert.equal(saved.status.period.spentMicros, 1000000);
    assert.equal(saved.status.period.joins, first.limits.seats);
    const last = saved.archives.at(-1);
    assert.equal((await next.operations.call("Recovery", "verify", { ...ref, id: last.id, digest: last.digest })).saved, host.native);
    const raised = await next.operations.call("Manager", "change", { ...ref, action: "monthly", limits: { spentMicros: 2000000 } });
    assert.equal(raised.available, true);
    assert.equal(await next.health(), 204);
    const reopened = { ...ref, revision: raised.revision };
    const drained = await next.operations.call("Manager", "change", { ...reopened, action: "drain" });
    assert.equal(drained.admitting, false);
    assert.equal((await next.joinPlayer(999)).status, 503);
    const ready = await next.operations.call("Manager", "change", { ...reopened, revision: drained.revision, action: "resume" });
    assert.equal(ready.mode, "open");
    await next.stop();
  });

test("rule: an overload cools down without spending another land’s allowance or unrevoking old code", () => {
  const current = "1".repeat(64), old = "2".repeat(64);
  for (const land of lands) {
    const host = new Budget(land, current, land !== "breakwater", null, 0);
    host.state = host.change({ action:"revoke", land, release:current, revision:0, version:old }, 0, 0);
    assert.equal(host.admit("probe", old, 0, 0), 410);
    assert.equal(host.admit("probe", current, 0, 0), 204);
    assert.equal(host.packet(host.limits.wireBytes + 1, 1), false);
    assert.equal(host.admit("join", current, 0, 2), 429);
    assert.equal(host.admit("join", current, 0, 10002), 204);
    for (let i=0;i<3;i++) host.failure(15000);
    assert.equal(host.admit("asset", current, 1, 15001), 429);
    assert.equal(host.admit("asset", current, 1, 60000), 204);
    assert.equal(host.status(0, 0, 60000).usage.joins, 0);
    assert.equal(host.status(0, 0, 60000).errors, 3);
  }
});

test("regression: a native shutdown notice stops reconnects even if the transport never reports close", () => {
  const exits = [], clients = [], timers = new Set();
  const BL = { gameWire: { frame: () => ({}) }, deferred: { landStopped: kind => exits.push(kind) } };
  class Client {
    static OPEN = 1;
    constructor() { clients.push(this); this.readyState = Client.OPEN; }
    send(data) { this.sent = data; }
    close(code) { this.closed = code; }
  }
  const add = fn => { timers.add(fn); return fn; };
  const remove = fn => timers.delete(fn);
  runInNewContext(read("src/js/game-net.js"), {
    window: { BL, addEventListener() {} }, location: new URL("https://fixture.test"),
    setTimeout: add, setInterval: add, clearTimeout: remove, clearInterval: remove, WebSocket: Client
  });
  for (const [kind, venue] of [["keep", "keep"], ["dsb-rescue", "dsb"]]) {
    const link = BL.gameNet.open(kind, venue), client = clients.at(-1);
    client.onopen();
    assert.equal(client.sent, "ping");
    client.onmessage({ data: '{"t":"welcome","you":42}' });
    assert.equal(link.state, "live");
    client.onmessage({ data: '{"t":"kick","reason":"land offline"}' });
    assert.equal(link.state, "refused");
    assert.equal(client.closed, 1000);
    assert.equal(client.onclose, null);
    assert.equal(timers.size, 0);
    link.close();
  }
  assert.deepEqual(exits, ["keep", "dsb-rescue"]);
});

test("rule: the visit watcher returns on withdrawal or sustained outage and cancels on departure", async () => {
  const BL = {}, pending = new Map();
  let status = 503, trips = 0, next = 0;
  runInNewContext(read("src/js/deferred.js"), { window: { BL }, AbortSignal,
    fetch: async () => ({ status }), clearTimeout: id => pending.delete(id),
    setTimeout: fn => { pending.set(++next, fn); return next; } });
  const step = async () => {
    for (const [id, fn] of pending) { pending.delete(id); await fn(); break; }
    await new Promise(resolve => setImmediate(resolve));
  };
  const visit = new AbortController();
  BL.deferred.watchLand("/health", visit.signal, () => trips++);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(trips, 0);
  status = 204;
  await step();
  status = 503;
  await step();
  assert.equal(trips, 0);
  await step();
  assert.equal(trips, 1);
  status = 410;
  BL.deferred.watchLand("/health", visit.signal, () => trips++);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(trips, 2);
  status = 204;
  BL.deferred.watchLand("/health", visit.signal, () => trips++);
  await new Promise(resolve => setImmediate(resolve));
  visit.abort();
  assert.equal(pending.size, 0);
});
