// Local workerd instances with independent namespaces. Only this test wrapper
// injects players. The shipped entry point has no HTTP operator or join route.
import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { buildManaged } from "../land-host/managed.mjs";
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

function prepare(t, land) {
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
    '  if (url.pathname === "/fixture-join") {',
    '    const id = url.searchParams.get("id");',
    '    const fields = ' + (native ? '{"x-game-name":' + JSON.stringify(venue) + ',"x-player-id":id,"x-player-login":"test"+id,"x-player-contributor":"1","x-game-session":"test"}' :
      '{"x-land-owner":id,"x-land-handle":"test"+id,"x-land-session":"test","x-land-voice":"1","x-land-release":' + JSON.stringify(version) + '}') + ';',
    '    return env.' + binding + '.getByName(' + JSON.stringify(venue) + ').fetch("https://room.internal/join",{headers:{upgrade:"websocket",...fields}});',
    '  }',
    '  return new Response(null,{status:404});',
    '} };'
  ].join("\n");
  const start = async () => {
    const mf = new Miniflare(convertV4MiniflareOptions({
      host: "127.0.0.1", port: 0,
      cf: false, telemetry: { enabled: false }, resourcePersistencePath: join(tmp, "storage"),
      // Only Core routes upgrades. Static assets and the game use separate
      // bindings exactly as they do when the land is a private service.
      workers: [{
        name: "fixture-core", compatibilityDate: config.compatibility_date,
        durableObjects: { [binding]: { className: kind, scriptName: config.name, useSQLite: true } },
        modulesRoot: root, modules: [mod("local-core.js", core)]
      }, {
        name: config.name, compatibilityDate: config.compatibility_date,
        ...(native ? { assets: { ...config.assets, directory: join(dir, "public"),
          routerConfig: { has_user_worker: true } } } : { r2Buckets: ["PACKAGE"] }),
        durableObjects: { [binding]: { className: kind, useSQLite: true } }, modulesRoot: root,
        modules: [mod("local-check.js", entry), mod("service.js", bundle), mod("experiments/native-lands/state-fixture.js"),
          mod("experiments/native-lands/state.js")]
      }]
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
    const asset = (url = route, method = "GET") => service.fetch(url, { method, headers: { "Sec-Fetch-Dest": "iframe" } });
    return { native, version, route, land, game, status, change, playerURL, joinPlayer, upload, asset, stop, start,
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
