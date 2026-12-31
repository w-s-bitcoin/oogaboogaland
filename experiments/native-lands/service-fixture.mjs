// Shared loopback lab for freshly built and frozen Workers. Only this wrapper
// supplies synthetic player identities. No production entry exposes these routes.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { operatorLab } from "../land-ops/lab.mjs";
import { rosterSize } from "../../worker/src/land-scaling.js";
import { root, read, spec } from "./source.mjs";

const { Miniflare, convertV4MiniflareOptions } = createRequire(join(root, "worker/package.json"))("miniflare");

export function serviceFixture({ tmp, dir, target, receipt, config, bundle, operations, operatorDir = tmp,
  streamPackage = operations, crowd, after }) {
  const native = !!receipt.manifest;
  const enrolled = !!config.vars?.LAND_BUILDER;
  if (enrolled && !operations) throw Error("Builder fixtures require the account and management bindings");
  const land = native ? receipt.manifest.land : receipt.id;
  const version = native ? receipt.manifest.version : receipt.version;
  const elastic = rosterSize(receipt.platform);
  const distributed = elastic || receipt.platform === "partitioned-v1";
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
    enrolled ? '  async refreshLooks() { await this.live.alarm(); }' :
      '  constructor(ctx,env) { super(ctx,{ ...env, DSB_ADMISSION:{ admit:(id,hash)=>hash==="test" }, LAND_SESSIONS:{ check:rows=>rows.length<=8 ? rows.map(()=>true) : [] } }); }',
    // Do not keep nested RPC return handles alive in Node between Worker swaps.
    '  async report() { return JSON.stringify(await this.operate({action:"status"})); }',
    '  async attempt(cmd) { try { return JSON.stringify(await this.operate(cmd)); } catch(e) { return JSON.stringify({error:e.message}); } }',
    ...(native ? [
      '  async readWorld() { return JSON.stringify(await this.inspectWorld()); }',
      '  async seedWorld() { await this.populate(); }'
    ] : []),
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
    streamPackage && !native ? '  if (url.pathname === "/fixture-package") return env.PACKAGE_SERVICE.fetch(' +
      JSON.stringify(route) + ', { headers: { "Sec-Fetch-Dest": "iframe" } });' : "",
    '  if (url.pathname === "/fixture-join") {',
    '    const id = url.searchParams.get("id");',
    '    const fields = ' + (native ? '{"x-game-name":' + JSON.stringify(venue) + ',"x-player-id":id,"x-player-login":"test"+id,"x-player-contributor":"1","x-game-session":"test"}' :
      '{"x-land-owner":id,"x-land-handle":"test"+id,"x-land-session":"test","x-land-voice":"1","x-land-release":' + JSON.stringify(version) + '}') + ';',
    distributed ? '    fields["x-land-arena"]=' + JSON.stringify(JSON.stringify(receipt.arena ||
      { name: "Pier", x: [-8,8], z: [-8,8], floor: 0 })) + '; fields["x-land-combat"]="' + (receipt.combat || 3) + '";' : "",
    elastic ? '    fields["x-land-roster"]=req.headers.get("x-fixture-roster") || "' + elastic + '";' : "",
    '    return env.' + binding + '.getByName(' + JSON.stringify(venue) + ').fetch("https://room.internal/join",{headers:{upgrade:"websocket",...fields}});',
    '  }',
    '  return new Response(null,{status:404});',
    '} };'
  ].join("\n");
  const targetGame = { className: kind, scriptName: config.name, useSQLite: true };
  const sessions = enrolled && config.services.find(row => row.binding === "LAND_SESSIONS");
  const catalog = enrolled && JSON.parse(readFileSync(join(target, "catalog.json"), "utf8"));
  const lab = operations && operatorLab(operatorDir, land, venue, targetGame, mod, catalog);
  const start = async () => {
    const mf = new Miniflare(convertV4MiniflareOptions({
      host: "127.0.0.1", port: 0,
      cf: false, telemetry: { enabled: false }, resourcePersistencePath: join(tmp, "storage"),
      // Only Core routes upgrades. Static assets and the game use separate
      // bindings exactly as they do when the land is a private service.
      workers: [{
        name: "fixture-core", compatibilityDate: config.compatibility_date,
        ...(streamPackage && !native ? { serviceBindings: { PACKAGE_SERVICE: config.name } } : {}),
        durableObjects: { [binding]: targetGame },
        modulesRoot: root, modules: [mod("local-core.js", core)]
      }, {
        name: config.name, compatibilityDate: config.compatibility_date,
        ...(native ? { assets: { ...config.assets, directory: join(dir, "public"),
          routerConfig: { has_user_worker: true } } } : { r2Buckets: ["PACKAGE"] }),
        ...(config.vars ? { bindings: config.vars } : {}),
        ...(enrolled ? { serviceBindings: { LAND_SESSIONS: {
          name: "local-control", entrypoint: sessions.entrypoint, props: sessions.props
        } } } : {}),
        durableObjects: Object.fromEntries(config.durable_objects.bindings.map(row =>
          [row.name, { className: row.class_name, useSQLite: true }])), modulesRoot: root,
        modules: [mod("local-check.js", entry), mod("service.js", bundle), mod("experiments/native-lands/state-fixture.js"),
          mod("experiments/native-lands/state.js"), ...(crowd ? [mod("experiments/native-lands/crowd-fixture.js")] : [])]
      }, ...(lab ? lab.workers : [])]
    }));
    let disposed = false;
    const stop = async () => { if (!disposed) { disposed = true; await mf.dispose(); } };
    after?.(stop);
    try {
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
      const status = async () => JSON.parse(await game.report());
      const change = async (action, fields = {}) => JSON.parse(await game.attempt({ land, release: version,
        revision: (await status()).revision, action, ...fields }));
      const service = await mf.getWorker(config.name);
      const asset = (url = route, method = "GET") => streamPackage && !native && method === "GET" && url === route ?
        fetch(new URL("/fixture-package", origin)) : service.fetch(url, { method, headers: { "Sec-Fetch-Dest": "iframe" } });
      return { native, version, route, land, game, status, change, playerURL, joinPlayer, upload, asset, stop, start,
        ...(enrolled ? { accounts: await mf.getD1Database("DB", "local-control") } : {}),
        operations: lab && await lab.connect(mf),
        health: () => native ? asset("https://native.internal/" + version + "/health").then(r => r.status) :
          game.reserve("probe", version) };
    } catch (error) { await stop(); throw error; }
  };
  return start;
}

export function event(ws, name, accepts = () => true, label = name) {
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
export async function enter(host, id) {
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

export async function stopped({ ws, link, exits, kind, id }) {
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

// Short full-room sample. Measure accepted game messages and actual fan-out,
// without a browser per socket or a connection to a live media provider.
export async function traffic(host, players) {
  const { land } = host;
  const pose = Array(31).fill(0), silence = new Uint8Array(641);
  if (!host.native) for (const player of players)
    player.ws.send(JSON.stringify({ voice: "talk", radius: 6, peers: players.filter(p => p !== player).map(p => p.seat) }));
  const before = (await host.operations.report()).status.period;
  const start = performance.now();
  for (let tick = 0; tick < 80; tick++) {
    for (const { ws, id } of players) {
      if (!host.native) {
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
