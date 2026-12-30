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
import { defaultThree } from "../player-sdk/versions.mjs";
import { localSites, landOrigin } from "../player-sdk/land-server.mjs";
import { Budget } from "../../worker/src/land-operations.js";
import { rosterSize } from "../../worker/src/land-scaling.js";
import { exerciseCrowd } from "./crowd.mjs";
import { recoverChambers, recoverCrowd } from "./recovery.mjs";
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

function fixture(tmp, id) {
  if (source && id === "breakwater") return resolve(source);
  const sites = localSites(8270), body = "<title>" + id + " offline fixture</title>";
  const file = "land-" + id + "-" + digest(body) + ".html";
  write(tmp, "games/" + file, body);
  write(tmp, "games/releases.json", { sites, releases: [{ id, file, three: defaultThree, origin: landOrigin(sites, id) }] });
  return tmp;
}

function prepare(t, land, operations = false, platform = "room-v1", seats, crowd = false) {
  const tmp = temp(t), native = land === "valhodl" || land === "dsb";
  const dir = native ? build(land, "local", null, null, tmp) : join(tmp, "room");
  const target = !native && fixture(tmp, land);
  const receipt = native ? json(join(dir, "receipt.json")) : buildManaged(target, land, "local", dir, platform, seats);
  const elastic = rosterSize(platform);
  const distributed = !native && (elastic || platform === "partitioned-v1");
  if (elastic) assert.equal(receipt.seats, seats);
  if (!native) assert.equal(receipt.platform, platform);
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
    distributed ? 'export { LandDirectory, LandMovementOwner } from "./service.js";' : "",
    elastic ? 'export { LandSocketHome } from "./service.js";' : "",
    'import { rehearsal } from "./experiments/native-lands/state-fixture.js";',
    crowd ? 'import { crowdFixture } from "./experiments/native-lands/crowd-fixture.js";' : "",
    'export class ' + kind + ' extends ' + (native ? "rehearsal(Base)" : crowd ? "crowdFixture(Base)" : "Base") + ' {',
    '  constructor(ctx,env) { super(ctx,{ ...env, DSB_ADMISSION:{ admit:(id,hash)=>hash==="test" }, LAND_SESSIONS:{ check:rows=>rows.length<=8 ? rows.map(()=>true) : [] } }); }',
    '  async attempt(cmd) { try { return await this.operate(cmd); } catch(e) { return { error:e.message }; } }',
    ...(distributed ? [
      '  async directory(q) { return JSON.stringify(await this.motion.command(q)); }',
      '  async writer(n, moves) {',
      '    const node = this.env.MOVEMENT_OWNERS.getByName("land-owner-" + n);',
      '    const result = await (moves ? node.input(n, moves) : node.baseline(n));',
      '    const text = JSON.stringify(result); result[Symbol.dispose]?.(); return text;',
      '  }'
    ] : []),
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
    distributed ? '    fields["x-land-arena"]=JSON.stringify({name:"Pier",x:[-8,8],z:[-8,8],floor:0}); fields["x-land-combat"]="3";' : "",
    elastic ? '    fields["x-land-roster"]=req.headers.get("x-fixture-roster") || "' + elastic + '";' : "",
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
        ...(distributed ? { bindings: config.vars } : {}),
        durableObjects: Object.fromEntries(config.durable_objects.bindings.map(row =>
          [row.name, { className: row.class_name, useSQLite: true }])), modulesRoot: root,
        modules: [mod("local-check.js", entry), mod("service.js", bundle), mod("experiments/native-lands/state-fixture.js"),
          mod("experiments/native-lands/state.js"), ...(crowd ? [mod("experiments/native-lands/crowd-fixture.js")] : [])]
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
    const joinPlayer = (id, roster) => mf.dispatchFetch("https://fixture.test/fixture-join?id=" + id,
      { headers: { upgrade: "websocket", ...(roster ? { "x-fixture-roster": String(roster) } : {}),
        ...(native ? {} : { "sec-websocket-protocol": "obl.land.v1" }) } });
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
    if (!host.native) {
      player.seat = packet.self;
      player.slot = packet.slot;
      player.roster = packet.players;
    }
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

test("contract: Breakwater shared movement survives handoff, renewal and replacement", { timeout: 90000 }, async t => {
  const host = await prepare(t, "breakwater", false, "partitioned-v1")();
  const command = async q => JSON.parse(await host.game.directory(q));
  const members = async () => (await command({ op: "snapshot" })).members;
  const writer = async (n, moves) => JSON.parse(await host.game.writer(n, moves)).accepted;
  await host.upload();
  const asset = await host.asset();
  assert.equal(asset.status, 200);
  const body = new Uint8Array(await asset.arrayBuffer());
  assert.equal(digest(body), host.version);
  t.diagnostic("Breakwater served " + body.length + " verified bytes");
  const a = await enter(host, 101), b = await enter(host, 102);
  const [one, two] = await members();
  assert.deepEqual([one.id, two.id], [101, 102]);
  assert.notEqual(one.owner, two.owner);
  assert.equal(one.zone, "land");
  assert.notEqual(one.session, "test");
  const send = (p, data) => p.ws.send(JSON.stringify(data));
  const receive = (p, type, check = () => true) => event(p.ws, "message", e => {
    if (typeof e.data !== "string" || e.data === "pong") return false;
    const m = JSON.parse(e.data);
    return m.type === type && check(m);
  }, type).then(e => JSON.parse(e.data));
  const move = async (p, peer, x) => {
    const data = Array(31).fill(0);
    data[0] = x;
    const received = receive(peer, "pose", m => m.id === p.seat);
    send(p, data);
    assert.deepEqual(await received, { type: "pose", id: p.seat, data });
  };
  const profile = receive(b, "profile");
  send(a, { equipment: { primary: "axe" }, away: false });
  assert.equal((await profile).id, a.seat);
  await Promise.all([move(a, b, 1), move(b, a, 2)]);
  const both = receive(a, "roster", m => m.players.every(p => p.listening));
  send(a, { voice: "talk", radius: 6, peers: [b.seat] });
  send(b, { voice: "listen", radius: 6, peers: [a.seat] });
  await both;
  b.ws.binaryType = "arraybuffer";
  const audio = event(b.ws, "message", e => e.data instanceof ArrayBuffer, "nearby voice");
  a.ws.send(new Uint8Array(641));
  assert.equal((await audio).data.byteLength, 641);
  const invite = receive(b, "duel", m => m.phase === "invited");
  send(a, { duel: "challenge", id: b.seat });
  const active = receive(a, "duel", m => m.phase === "active");
  send(b, { duel: "accept", id: (await invite).id });
  assert.equal((await active).peer, b.seat);
  const done = receive(b, "duel", m => m.phase === "ended");
  send(a, { duel: "yield", id: (await active).id });
  await done;

  // The managed coordinate envelope is wider than the island's. Both the
  // writer and the directory have to accept it for a handoff to succeed.
  await move(a, b, 900);
  const [before] = await writer(one.owner);
  assert.equal(before.x, 900);
  const moved = await command({ op: "move", id: one.id, owner: one.owner, generation: one.generation,
    session: one.session, destination: two.owner, transfer: crypto.randomUUID() });
  assert.equal(moved.ok, true);
  assert.ok(moved.generation > one.generation);
  assert.deepEqual(await writer(one.owner, [{ ...before, x: 100, sequence: before.sequence + 1 }]), []);
  assert.deepEqual(await writer(one.owner), []);
  assert.equal((await writer(two.owner)).find(p => p.id === one.id).x, 900);
  await move(a, b, 901);
  const current = (await writer(two.owner)).find(p => p.id === one.id);
  assert.equal(current.x, 901);
  assert.equal(current.generation, moved.generation);
  assert.ok(current.sequence > before.sequence);
  assert.deepEqual(await writer(two.owner, [{ ...current, x: 902 }]), []);
  t.diagnostic("Two owners, one live transfer, stale writer and duplicate sequence rejected");

  // Let the actual room alarm run, including its Core session check.
  const until = Date.now() + 30000;
  while ((await members())[1]?.expiresAt <= two.expiresAt && Date.now() < until)
    await new Promise(resolve => setTimeout(resolve, 500));
  const renewed = await members();
  assert.ok(renewed[0].expiresAt > moved.expiresAt && renewed[1].expiresAt > two.expiresAt);
  const closed = event(a.ws, "close");
  const replacement = await enter(host, 101);
  assert.equal((await closed).code, 4001);
  assert.notEqual(replacement.seat, a.seat);
  assert.notEqual((await members())[0].session, one.session);
  assert.deepEqual(await writer(two.owner, [{ ...current, sequence: current.sequence + 1 }]), []);
  await move(replacement, b, 903);
  const exits = Promise.all([stopped(replacement), stopped(b)]);
  await host.change("stop");
  await exits;
  const deadline = Date.now() + 3000;
  while ((await members()).length && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 30));
  assert.deepEqual(await members(), []);
  assert.deepEqual(await writer(two.owner), []);
  assert.equal((await host.joinPlayer(103)).status, 410);
});

test("rule: Breakwater refuses an incompatible replacement and stops relaying a revoked writer", async t => {
  const host = await prepare(t, "breakwater", false, "partitioned-v1")();
  const a = await enter(host, 101), b = await enter(host, 102);
  const directory = async q => JSON.parse(await host.game.directory(q));
  const [prior] = (await directory({ op: "snapshot" })).members;
  const wrong = await host.game.fetch("https://room.internal/join", { headers: {
    upgrade: "websocket", "x-land-owner": "101", "x-land-handle": "test101",
    "x-land-session": "test", "x-land-release": host.version, "x-land-combat": "1"
  } });
  assert.equal(wrong.status, 403);
  assert.equal((await directory({ op: "read", id: prior.id, session: prior.session })).generation, prior.generation);
  assert.equal((await directory({ ...prior, op: "release" })).ok, true);
  const poses = [];
  b.ws.addEventListener("message", e => {
    const m = JSON.parse(e.data);
    if (m.type === "pose") poses.push(m.id);
  });
  const gone = event(a.ws, "close");
  const roster = event(b.ws, "message", e => JSON.parse(e.data).players?.length === 1);
  a.ws.send(JSON.stringify(Array(31).fill(0)));
  assert.equal((await gone).code, 4012);
  await roster;
  assert.deepEqual(poses, []);
  const returning = await enter(host, 101);
  const seen = event(returning.ws, "message", e => JSON.parse(e.data).type === "pose");
  b.ws.send(JSON.stringify(Array(31).fill(0)));
  assert.equal(JSON.parse((await seen).data).id, b.seat);
  assert.equal(b.ws.readyState, WebSocket.OPEN);
  returning.ws.close();
  b.ws.close();
});

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function waitFor(h, players, homes, owners, timeout = 5000) {
  const deadline = Date.now() + timeout;
  let last;
  do {
    const s = await h.status();
    last = [s.players, s.scaling.homes, s.scaling.owners];
    if (last[0] === players && last[1] === homes && last[2] === owners) return;
    await pause(100);
  } while (Date.now() < deadline);
  assert.deepEqual(last, [players, homes, owners], "players, socket homes, movement owners");
}

test("contract: elastic Breakwater scales one shared world through four homes with independent caps",
  { timeout: 100000 }, async t => {
    const h = await prepare(t, "breakwater", false, "elastic-v1", 32)();
    const other = await prepare(t, "quiet-bay", false, "elastic-v1", 3)();
    await h.upload();
    const bytes = new Uint8Array(await (await h.asset()).arrayBuffer());
    assert.equal(digest(bytes), h.version);
    t.diagnostic("Verified Breakwater package " + bytes.length + " bytes");
    assert.equal((await h.game.fetch("https://room.internal/join", { headers: {
      upgrade: "websocket", "x-land-release": h.version, "x-land-owner": "20",
      "x-land-handle": "test20", "x-land-session": "test" } })).status, 409);
    await waitFor(h, 0, 0, 0);
    const quiet = await Promise.all([101,102,103].map(id => enter(other, id)));
    await waitFor(other, 3, 1, 1);
    assert.equal((await other.joinPlayer(104)).status, 429);
    const players = [];
    for (const [count, homes] of [[1,1],[6,1],[7,2],[13,3],[19,4],[32,4]]) {
      const start = players.length;
      players.push(...await Promise.all(Array.from({ length: count-start }, (_, i) => enter(h, 101+start+i))));
      await waitFor(h, count, homes, homes);
      t.diagnostic(count + " players on " + homes + " homes and " + homes + " owners");
    }
    assert.equal((await h.joinPlayer(200)).status, 429);
    const a = players[0], b = players.find(p => p.slot === 31);
    assert.equal(b.roster.length, 32);
    assert.ok(b.roster.every(p => players.some(v => v.seat === p.id)));
    assert.ok(b.roster.every(p => !quiet.some(q => q.seat === p.id)));
    const seen = players.map(() => new Set());
    for (const [i, p] of players.entries()) {
      p.ws.binaryType = "arraybuffer";
      p.ws.addEventListener("message", e => {
        if (typeof e.data !== "string") return;
        const m = JSON.parse(e.data);
        if (m.type === "pose") seen[i].add(m.id);
      });
    }
    const message = (p, check) => event(p.ws, "message", e => typeof e.data === "string" && check(JSON.parse(e.data)));
    const voiced = message(a, m => m.players?.filter(p => p.listening).length === 2);
    for (const p of [a,b]) p.ws.send(JSON.stringify({ voice: p === a ? "listen" : "talk", radius: 6,
      peers: players.filter(v => p !== v).map(v => v.seat) }));
    await voiced;
    const before = await h.status();
    for (let tick = 0; tick < 60; tick++) {
      for (const p of players) {
        const data = Array(31).fill(0);
        data[0] = p.slot / 16;
        data[2] = tick / 100;
        p.ws.send(JSON.stringify(data));
      }
      await pause(50);
    }
    for (const [i, received] of seen.entries()) {
      assert.equal(received.size, 31);
      assert.ok(!received.has(players[i].seat));
    }
    const audio = event(a.ws, "message", e => e.data instanceof ArrayBuffer, "slot 31 voice");
    b.ws.send(new Uint8Array(641));
    assert.equal(new Uint8Array((await audio).data)[0], 31);
    t.diagnostic("Last slot delivered audio across the private socket link");
    const invite = message(b, m => m.type === "duel" && m.phase === "invited");
    a.ws.send(JSON.stringify({ duel: "challenge", id: b.seat }));
    assert.equal(JSON.parse((await invite).data).peer, a.seat);
    const flag = message(a, m => m.type === "roster" && m.flags === 4);
    b.ws.send(JSON.stringify({ action: "activate", key: 2 }));
    await flag;
    const after = await h.status();
    assert.equal(after.dropped, 0);
    assert.equal(after.errors, 0);
    assert.ok(after.period.messages - before.period.messages >= 32*60);
    t.diagnostic("All 32 saw 31 peers, slot 31 voice, duel invitation and shared flag delivered, zero budget drops");
    const closing = Promise.all(players.map(stopped));
    await h.change("stop");
    await closing;
    await waitFor(h, 0, 0, 0);
    assert.equal((await h.joinPlayer(101)).status, 410);
    await waitFor(other, 3, 1, 1);
    const alive = message(quiet[0], m => m.type === "roster" && m.flags === 8);
    quiet[1].ws.send(JSON.stringify({ action: "activate", key: 3 }));
    await alive;
    for (const p of quiet) p.ws.close();
    await waitFor(other, 0, 0, 0);
  });

if (process.env.BREAKWATER_RECOVERY === "1") {
  for (const n of [32,128]) test("contract: Breakwater recovery " + n, { timeout: 120000 }, async t => {
    assert.ok(source, "Set BREAKWATER_HOST to the installed local release");
    const h = await prepare(t, "breakwater", false, n === 32 ? "elastic-v1" : "crowd-local", n, true)();
    await h.upload();
    assert.equal(digest(new Uint8Array(await (await h.asset()).arrayBuffer())), h.version);
    if (n === 32) await recoverChambers(t, h);
    else await recoverCrowd(t, h, n);
  });
}

if (process.env.BREAKWATER_CROWD === "1") {
  test("rule: Breakwater crowd limits stay local", t => {
    const dir = temp(t);
    const build = (stage, profile, n) => buildManaged(source, "breakwater", stage, dir, profile, n);
    for (const stage of ["staging","production"])
      assert.throws(() => build(stage, "crowd-local", 128), /Unsupported multiplayer/);
    assert.throws(() => build("local", "elastic-v1", 33), /seat limit/);
    assert.throws(() => build("local", "crowd-local", 129), /seat limit/);
  });
  for (const n of [32,48,64,96,128]) test("contract: Breakwater crowd " + n, { timeout: 120000 }, async t => {
    assert.ok(source, "Set BREAKWATER_HOST to the installed local release");
    const profile = n === 32 ? "elastic-v1" : "crowd-local";
    const h = await prepare(t, "breakwater", false, profile, n, true)();
    const sample = async method => (await h.game.fetch("https://fixture.internal/crowd", { method })).json();
    h.status = () => sample("GET");
    await h.upload();
    const bytes = new Uint8Array(await (await h.asset()).arrayBuffer());
    assert.equal(digest(bytes), h.version);
    if (profile === "crowd-local") assert.equal((await h.joinPlayer(1, 32)).status, 409);
    const players = await exerciseCrowd(t, h, n, enter, event);
    const closing = Promise.all(players.map(stopped));
    assert.equal((await sample("POST")).mode, "stop");
    await closing;
    await waitFor(h, 0, 0, 0);
    assert.equal((await h.status()).remaining, 0, "all movement leases released");
  });
}

test("rule: elastic Breakwater retires idle homes and consolidates movement without reconnecting",
  { timeout: 90000 }, async t => {
    const h = await prepare(t, "breakwater", false, "elastic-v1", 18)();
    const players = [];
    for (let i = 0; i < 14; i++) players.push(await enter(h, 100+i));
    await waitFor(h, 14, 3, 3);
    const a = players[0], b = players[6];
    for (const p of players) p.ws.send(JSON.stringify(Array(31).fill(0)));
    await event(a.ws, "message", e => JSON.parse(e.data).id === b.seat);
    for (const p of players) if (p !== a && p !== b) p.ws.close();
    await waitFor(h, 2, 2, 2);
    assert.equal((await h.change("drain")).mode, "drain");
    assert.equal((await h.joinPlayer(333)).status, 503);
    await waitFor(h, 2, 2, 1, 53000);
    const owners = JSON.parse(await h.game.directory({ op: "counts" })).owners;
    assert.equal(owners.filter(n => n.active === 2).length, 1);
    const resumed = event(a.ws, "message", e => JSON.parse(e.data).id === b.seat);
    const pose = Array(31).fill(0);
    pose[0] = 1234;
    b.ws.send(JSON.stringify(pose));
    assert.equal(JSON.parse((await resumed).data).data[0], 1234);
    b.ws.close();
    await waitFor(h, 1, 1, 1);
    await h.change("resume");
    await h.change("limits", { limits: { seats: 10 } });
    const more = await Promise.all(Array.from({ length: 9 }, (_, i) => enter(h, 200+i)));
    await waitFor(h, 10, 2, 2);
    assert.equal((await h.joinPlayer(300)).status, 429);
    for (const p of [a,...more]) p.ws.close();
    await waitFor(h, 0, 0, 0);
  });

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
    const host = await prepare(t, land, true, land === "breakwater" ? "partitioned-v1" : "room-v1")();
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
    // Start near the minute boundary. The same window must also cover filling
    // the room, verifying the backup and moving all players before the refusal.
    if (source && !host.native) {
      const elapsed = Date.now() % 60000;
      if (elapsed > 10000) await new Promise(resolve => setTimeout(resolve, 60010 - elapsed));
    }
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
      if (!host.native) {
        const { owners } = JSON.parse(await host.game.directory({ op: "counts" }));
        assert.deepEqual(owners.map(p => p.active), [4, 4]);
        for (const { owner } of owners) assert.equal(JSON.parse(await host.game.writer(owner)).accepted.length, 4);
        t.diagnostic("Breakwater confirmed four live movers on each private owner");
      }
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
