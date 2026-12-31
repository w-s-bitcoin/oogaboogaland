// A disposable fourth service, built from the standalone archive. Only the
// local account transport is substituted. The two clients run the shipped
// room handler and wire format against the candidate's ordinary room Worker.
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
import { boot, healthy } from "./backend-checks.mjs";

async function until(done, label) {
  const end = Date.now() + 8000;
  while (!done()) {
    if (Date.now() >= end) throw Error("Starter did not receive " + label);
    await sleep(20);
  }
}

async function visit(host, root) {
  const read = file => readFileSync(join(root, file), "utf8");
  const wire = read("worker/src/land-wire.js").replaceAll("export ", "");
  const chamber = read("worker/src/land/peer.js") + "\n" + read("experiments/land-host/room-client.js");
  const players = [];
  try {
    for (const id of [101, 102]) {
      class Bridge extends WebSocket {
        constructor(url, protocols) {
          assert.equal(new URL(url).pathname, "/_travel/room/" + host.land);
          assert.equal(protocols[0], "obl.land.v1");
          super(host.playerURL(id), [protocols[0]]);
        }
      }
      const connect = runInNewContext([wire, chamber, "joinLandRoom"].join("\n"), {
        location: new URL("http://127.0.0.1:8180"), WebSocket: Bridge, URL, AbortController,
        performance, setTimeout, clearTimeout, setInterval, clearInterval
      });
      const p = { id, release: { id: host.land }, handle: "test" + id,
        publicLook: { away: false, equipment: {} }, port: { postMessage(message) {
          if (message.op === "room") p.room = message;
          if (message.op === "pose") p.pose = message;
        } } };
      p.leave = connect({ characters: {} }, p, async () => ({ code: "local", verifier: "local" }));
      players.push(p);
    }
    await until(() => players.every(p => p.room?.players.length === 2), "both peers");
    assert.notEqual(players[0].room.self, players[1].room.self);
    for (const p of players) {
      const pose = Array(31).fill(0);
      pose[0] = p.id;
      p.sendPose(pose);
    }
    await until(() => players.every((p, i) => p.pose?.data[0] === players[1-i].id &&
      p.pose.id === players[1-i].room.self), "two-way movement");
    assert.equal((await host.status()).players, 2);
    await healthy(host);
  } finally {
    for (const p of players) p.leave();
  }
}

export async function starterCheck(tmp, checkout) {
  mkdirSync(tmp);
  const { project, packed, installer, archive, digest: archiveHash, root } = await installStarter(tmp);
  const { connected } = project(join(tmp, "beacon-meadow"), true, { voice: true, duels: true, stream: true });
  const sites = localSites(8180), games = join(tmp, "games"), dir = join(tmp, "worker");
  mkdirSync(games);
  const { three, adapters } = packed.starterAssets();
  const [row] = installer.installLands(games, [installer.readLand(connected)],
    (_, combat) => three + "\n;\n" + adapters.get(combat), sites);
  write(games, "releases.json", { sites, releases: [row] });
  const receipt = buildManaged(tmp, row.id, "local", dir, "room-v1", undefined, checkout);
  const path = join(dir, "wrangler.json"), bundle = compile(path, tmp);
  const host = await boot({ dir, target: tmp, receipt, config: json(path), bundle }, join(tmp, "runtime"));
  try {
    const response = await host.asset();
    assert.equal(response.status, 200);
    assert.equal(digest(new Uint8Array(await response.arrayBuffer())), receipt.version);
    await visit(host, root);
    return { archive, digest: archiveHash, client: receipt.version, worker: digest(bundle), players: 2 };
  } finally { await host.stop(); }
}
