// Only the loopback fixture can interrupt a private link or a writer.
// The 32-seat run uses the real trusted chamber. The wider load generator
// uses its delay policy with a separate, local-only roster protocol.
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { read } from "./source.mjs";

const chamber = read("worker/src/land/peer.js") + "\n" + read("experiments/land-host/room-client.js");
const wire = read("worker/src/land-wire.js").replaceAll("export ", "");
const failure = async (h, body) => (await h.game.fetch("https://fixture.internal/failure", { method: "POST", body })).json();
const sample = async (h, method = "GET") => (await h.game.fetch("https://fixture.internal/crowd", { method })).json();

async function until(ok, reason, timeout = 10000) {
  const deadline = Date.now() + timeout;
  do {
    if (await ok()) return;
    await sleep(25);
  } while (Date.now() < deadline);
  assert.fail(reason);
}

function spread(t, phase, times, began) {
  const start = Math.min(...times);
  const bins = new Map();
  for (const at of times) {
    const bin = Math.floor((at - start) / 100);
    bins.set(bin, (bins.get(bin) || 0) + 1);
  }
  const peak = Math.max(...bins.values());
  t.diagnostic(phase + ": " + times.length + " returned in " + (Date.now() - began) +
    " ms, busiest 100 ms bucket " + peak + ", retry span " + (Math.max(...times) - start) + " ms");
  assert.ok(bins.size > 1, "retries spread over multiple time windows");
}

async function settled(h, n) {
  const counts = await failure(h, "state");
  assert.deepEqual(counts, { writers: n, unique: n, views: n, pending: 0 });
  const s = await sample(h);
  assert.equal(s.players, n);
  assert.equal(s.dropped, 0);
  assert.equal(s.denied, 0);
  assert.equal(s.errors, 0);
  assert.equal(s.scaling.homes, s.scaling.maximum);
  assert.equal(s.scaling.owners, s.scaling.maximum);
}

async function stop(h) {
  assert.equal((await sample(h, "POST")).mode, "stop");
  await until(async () => {
    const s = await sample(h);
    return !s.players && !s.remaining && !s.scaling.homes;
  }, "shutdown releases every writer and connection");
  assert.equal((await h.joinPlayer(1001)).status, 410);
}

export async function recoverChambers(t, host) {
  let h = host, restart;
  const grants = new Map(), players = [];
  class Bridge extends WebSocket {
    constructor(url, protocols) {
      const p = grants.get(protocols[1]);
      assert.ok(p && protocols[2] === "proof." + p.proof && protocols[3] === "roster.32");
      grants.delete(protocols[1]);
      super(h.playerURL(p.id), ["obl.land.v1"]);
      p.socket = this;
      p.starts.push(Date.now());
    }
  }
  const join = runInNewContext([wire, chamber, "joinLandRoom"].join("\n"), {
    location: new URL("https://fixture.test"), WebSocket: Bridge, URL, AbortController, performance,
    setTimeout, clearTimeout, setInterval, clearInterval
  });
  function enter(id) {
    const p = { id, starts: [], joins: 0, offline: 0, profiles: new Set(), poses: new Map(), pulses: 0 };
    players.push(p);
    const visit = p.visit = { release: { id: "breakwater" }, handle: "test" + id, accountOnly: true,
      publicLook: { away: false, equipment: {} }, offline() { p.offline++; },
      port: { postMessage(m) {
        if (m.op === "room") {
          if (m.self && p.room?.self !== m.self) p.joins++;
          p.room = m;
          for (const key of p.profiles) if (!m.players.some(row => row.id === key)) p.profiles.delete(key);
          for (const key of p.poses.keys()) if (!m.players.some(row => row.id === key)) p.poses.delete(key);
        }
        if (m.op === "peer") p.profiles.add(m.id);
        if (m.op === "pose") p.poses.set(m.id, m.data[0]);
        if (m.op === "pulse") p.pulses++;
      } } };
    p.leave = join({ characters: {} }, visit, async signal => {
      await restart;
      signal.throwIfAborted();
      const code = crypto.randomUUID();
      p.proof = crypto.randomUUID();
      grants.set("code." + code, p);
      return { code, verifier: p.proof };
    });
  }
  const move = (p, offset) => {
    const pose = Array(31).fill(0);
    pose[0] = offset + p.id;
    p.visit.sendPose(pose);
  };
  async function verify(flags, offset) {
    await until(() => players.every(p => p.room.players.length === players.length &&
      p.room.flags === flags && p.profiles.size === players.length - 1), "every seat sees the roster, flags and appearances");
    const current = new Map(players.map(p => [p.room.self, p.visit.handle]));
    assert.equal(current.size, players.length);
    assert.equal(new Set(players.map(p => p.room.slot)).size, players.length);
    for (const p of players) {
      for (const row of p.room.players) assert.equal(current.get(row.id), row.handle);
      move(p, offset);
    }
    await until(() => players.every(p => players.every(q => p === q ||
      p.poses.get(q.room.self) === offset + q.id)), "fresh movement from all current writers reaches every peer");
    await settled(h, players.length);
    assert.equal(grants.size, 0);
  }
  try {
    for (let id = 1; id <= 32; id++) enter(id);
    await verify(0, 0);
    const first = players[0];
    first.visit.sendAction(first.room.self, { action: "activate", key: 2 });
    first.visit.sendAction(first.room.self, { action: "pulse", key: 1, value: 10 });
    await until(() => players.every(p => p.room.flags === 4 && p.pulses === +(p !== first)), "initial switches and pulse");
    for (const kind of ["home", "writer", "all"]) {
      const previous = players.map(p => p.room.self), began = Date.now();
      const { count } = await failure(h, kind);
      assert.equal(count, kind === "all" ? 32 : 8);
      if (kind === "writer") {
        await sleep(60);
        for (const p of players) move(p, 200);
      }
      await until(() => players.filter(p => p.room.status === "reconnecting").length === count,
        "only players in the affected group disconnect");
      if (kind === "writer") await failure(h, "restore");
      const affected = players.filter(p => !p.room.self);
      const others = players.filter(p => p.room.self);
      if (others.length) {
        const [a, b] = others;
        await sleep(60);
        move(a, 300);
        await until(() => b.poses.get(a.room.self) === 300 + a.id, "unaffected groups keep moving");
      } else {
        // Real process restart with the same local storage, no live sockets.
        restart = h.stop().then(() => h.start()).then(next => { h = next; });
        await restart;
      }
      await until(() => affected.every(p => p.room.status === "joined"), "all affected chambers reconnect", 18000);
      spread(t, kind, affected.map(p => p.starts.at(-1)), began);
      for (const [i, p] of players.entries()) {
        assert.equal(p.room.self !== previous[i], affected.includes(p));
        assert.equal(p.starts.length, p.joins, "one fresh upgrade per admission");
        assert.equal(p.pulses, +(p !== first), "effects never replay");
        p.visit.sendAction(previous[i], { action: "activate", key: affected.includes(p) ? 3 : 2 });
      }
      await verify(4, 400 + players[0].joins * 100);
    }
    await stop(h);
    await until(() => players.every(p => p.offline === 1), "all chambers honor the operator stop");
    assert.equal(players.reduce((sum, p) => sum + p.starts.length, 0), 80);
  } finally {
    for (const p of players) p.leave();
  }
}

// The local-only roster can exercise a much larger outage without changing
// the live chamber's admission rules or shipping wider packets to players.
export async function recoverCrowd(t, h, n) {
  const delay = runInNewContext(chamber + "\nlandRetryDelay");
  const players = Array.from({ length: n }, (_, i) => ({ id: i+1, started: [], closed: [] }));
  let running = true;
  function open(p) {
    if (!running) return;
    p.started.push(Date.now());
    const ws = p.ws = new WebSocket(h.playerURL(p.id), ["obl.land.v1"]);
    ws.onclose = e => {
      p.closed.push(e.code);
      p.roster = null;
      if (running && e.code === 4012 && p.started.length === 1)
        p.timer = setTimeout(() => open(p), delay(0));
    };
    ws.onmessage = ({ data }) => {
      if (data === "pong") return;
      const m = JSON.parse(data);
      if (m.type === "roster") {
        if (!p.roster) {
          ws.send('{"poses":1}');
          ws.send('{"equipment":{},"away":false}');
        }
        p.roster = m;
      } else if (m.type === "poses") {
        for (const [id, pose] of m.rows) if (id === players[0].roster?.self) p.x = pose[0];
      }
    };
  }
  try {
    for (const p of players) open(p);
    await until(() => players.every(p => p.roster?.players.length === n), "full initial crowd", 20000);
    const old = new Set(players.map(p => p.roster.self));
    players[0].ws.send('{"action":"activate","key":1}');
    await until(() => players.every(p => p.roster.flags === 2), "all see the first switch");
    await settled(h, n);
    const began = Date.now();
    assert.equal((await failure(h, "all")).count, n);
    await until(() => players.every(p => p.started.length === 2 && p.roster?.players.length === n &&
      p.roster.flags === 2), "entire crowd returns with shared state", 20000);
    spread(t, "all homes", players.map(p => p.started[1]), began);
    const ids = new Set(players.map(p => p.roster.self));
    assert.equal(ids.size, n);
    for (const p of players) {
      assert.deepEqual(p.closed, [4012]);
      assert.ok(!old.has(p.roster.self));
      assert.ok(p.roster.players.every(row => ids.has(row.id)));
    }
    const pose = Array(31).fill(0);
    pose[0] = 50;
    players[0].ws.send(JSON.stringify(pose));
    await until(() => players.slice(1).every(p => p.x === 50), "movement after the wave");
    await settled(h, n);
    await stop(h);
    await until(() => players.every(p => p.closed[1] === 4013), "every socket receives shutdown");
  } finally {
    running = false;
    for (const p of players) {
      clearTimeout(p.timer);
      p.ws?.close();
    }
  }
}
