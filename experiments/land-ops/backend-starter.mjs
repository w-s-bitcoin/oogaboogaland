// A disposable fourth service, built from the standalone archive. Only the
// local account transport is substituted. Run the shipped room handler
// against both the ordinary room and a hosted room spanning two homes.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { installStarter } from "../land-host/starter-fixture.mjs";
import { buildManaged } from "../land-host/managed.mjs";
import { compile, json } from "../native-lands/artifact.mjs";
import { write } from "../native-lands/source.mjs";
import { localSites } from "../player-sdk/land-server.mjs";
import { digest } from "../player-sdk/package.mjs";
import { target } from "../../worker/src/land-scaling.js";
import { landMaxSeats } from "../../worker/src/land-wire.js";
import { boot, healthy } from "./backend-checks.mjs";

async function until(done, label) {
  const end = Date.now() + 8000;
  while (!done()) {
    if (Date.now() >= end) throw Error("Starter did not receive " + label);
    await sleep(20);
  }
}

async function visit(host, root, hosted) {
  const read = file => readFileSync(join(root, file), "utf8");
  const wire = read("worker/src/land-wire.js").replaceAll("export ", "");
  const chamber = read("worker/src/land/peer.js") + "\n" + read("experiments/land-host/room-client.js");
  const players = [], count = hosted ? target + 1 : 2;
  try {
    for (let id = 101; id < 101 + count; id++) {
      class Bridge extends WebSocket {
        constructor(url, protocols) {
          assert.equal(new URL(url).pathname, (hosted ? "/api/land-travel/" : "/_travel/") + "room/" + host.land);
          assert.equal(protocols[0], "obl.land.v1");
          if (hosted) assert.equal(protocols[3], "roster." + landMaxSeats);
          super(host.playerURL(id), [protocols[0]]);
          this.addEventListener("message", e => {
            if (typeof e.data === "string" && e.data.startsWith('{"type":"poses",')) p.batched = true;
          });
        }
      }
      const connect = runInNewContext([wire, chamber, "joinLandRoom"].join("\n"), {
        location: new URL("http://127.0.0.1:8180"), WebSocket: Bridge, URL, AbortController,
        performance, setTimeout, clearTimeout, setInterval, clearInterval
      });
      const p = { id, accountOnly: hosted, poses: new Map(), release: { id: host.land }, handle: "test" + id,
        publicLook: { away: false, equipment: {} }, port: { postMessage(message) {
          if (message.op === "room") p.room = message;
          if (message.op === "pose") p.poses.set(message.id, message.data[0]);
        } } };
      p.leave = connect({ characters: {} }, p, async () => ({ code: "local", verifier: "local" }));
      players.push(p);
    }
    await until(() => players.every(p => p.room?.players.length === count), "full roster");
    assert.equal(new Set(players.map(p => p.room.self)).size, count);
    for (const p of players) {
      const pose = Array(31).fill(0);
      pose[0] = p.id;
      p.sendPose(pose);
    }
    await until(() => players.every(p => players.every(other =>
      p === other || p.poses.get(other.room.self) === other.id)), "two-way movement");
    const { players: joined, scaling } = await host.status();
    assert.equal(joined, count);
    if (hosted) {
      assert.ok(players.every(p => p.batched), "The chamber must negotiate batched poses");
      assert.equal(scaling.homes, 2);
      assert.equal(scaling.owners, 2);
    }
    await healthy(host);
    return { players: joined, scaling };
  } finally {
    for (const p of players) p.leave();
  }
}

export async function starterCheck(tmp, checkout) {
  mkdirSync(tmp);
  const { project, packed, installer, archive, digest: archiveHash, root } = await installStarter(tmp);
  const { connected } = project(join(tmp, "beacon-meadow"), true, { voice: true, duels: true, stream: true });
  const sites = localSites(8180), games = join(tmp, "games");
  mkdirSync(games);
  const { three, adapters } = packed.starterAssets();
  const [row] = installer.installLands(games, [installer.readLand(connected)],
    (_, combat) => three + "\n;\n" + adapters.get(combat), sites);
  write(games, "releases.json", { sites, releases: [row] });
  async function check(platform, seats) {
    const dir = join(tmp, platform);
    const receipt = buildManaged(tmp, row.id, "local", dir, platform, seats, checkout);
    const path = join(dir, "wrangler.json"), bundle = compile(path, dir);
    const host = await boot({ dir, target: tmp, receipt, config: json(path), bundle }, join(dir, "runtime"));
    try {
      const response = await host.asset();
      assert.equal(response.status, 200);
      assert.equal(digest(new Uint8Array(await response.arrayBuffer())), receipt.version);
      return { platform, client: receipt.version, worker: digest(bundle), ...await visit(host, root, !!seats) };
    } finally { await host.stop(); }
  }
  const ordinary = await check("room-v1");
  const hosted = await check("elastic-v1", landMaxSeats);
  assert.equal(ordinary.client, hosted.client);
  return { archive, digest: archiveHash, ...ordinary, hosted };
}
