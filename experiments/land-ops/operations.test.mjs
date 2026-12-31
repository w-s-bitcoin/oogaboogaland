import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { Budget } from "../../worker/src/land-operations.js";
import { open, seal, prune } from "./vault.js";
import "../../worker/test/cloudflare-host.mjs";
const { Desk, warnings } = await import("./operator.js");

const release = "a".repeat(64), land = "breakwater", now = Date.UTC(2026, 11, 31, 23);
const dummy = () => new Budget(land, release, false, null, now);
const report = () => ({ ...dummy().status(0, 0, now), stage: "local", routed: true });

test("rule: the monthly cap survives hibernation and a new year never clears a stop", () => {
  let b = dummy();
  const set = (action, args) => {
    b.state = b.change({ action, land, release, revision: b.state.revision, ...args }, 0, 0, now);
  };
  set("monthly", { limits: { messages: 4097, joins: 1, requests: 2, assetBytes: 10, spentMicros: 99 } });
  assert.equal(b.admit("join", release, 0, now), 503);
  set("spend", { month: "2026-12", measuredAt: now, spentMicros: 1 });
  assert.throws(() => set("spend", { month: "2026-12", measuredAt: now - 1, spentMicros: 2 }), /cumulative/);
  assert.equal(b.admit("join", release, 0, now), 204);
  assert.equal(b.admit("asset", release, 10, now), 204);
  assert.equal(b.admit("asset", release, 1, now), 429);
  assert.equal(b.admit("join", release, 0, now + 60000), 429);
  assert.equal(b.admit("asset", release, 0, now + 960000), 503);
  assert.ok(b.packet(null, now + 960001));
  b = new Budget(land, release, false, structuredClone(b.state), now + 960002);
  assert.equal(b.packet(null, now + 960002), true);
  assert.equal(b.packet(null, now + 960003), false);
  assert.equal(b.blocked(), true);
  set("stop");
  const row = b.status(0, 0, Date.UTC(2027, 0, 1));
  assert.equal(row.period.month, "2027-01");
  assert.equal(row.period.spentMicros, 0);
  assert.equal(row.period.messages, 0);
  assert.equal(row.mode, "stop");
  assert.equal(row.available, false);
});

test("rule: the archive is bound to a private receipt, expires and remains readable during key rotation", async () => {
  const values = new Map(), keys = { old: randomBytes(32).toString("base64"), new: randomBytes(32).toString("base64") };
  const env = { STAGE: "local", LAND: land, BACKUP_KEYS: JSON.stringify({ active: "old", keys }), ARCHIVES: {
    put: (name, bytes) => values.set(name, bytes),
    get: name => ({ size: values.get(name).length, arrayBuffer: () => values.get(name) }),
    delete: paths => paths.forEach(name => values.delete(name))
  } };
  const source = { generation: "g", world: null };
  const ref = await seal(env, now, report(), source);
  const bytes = [...values.values()][0];
  assert.ok(!Buffer.from(bytes).includes(release));
  env.BACKUP_KEYS = JSON.stringify({ active: "new", keys });
  assert.equal((await open(env, ref, now)).release, release);
  await assert.rejects(open(env, { ...ref, expires: ref.expires + 1000 }, now));
  await assert.rejects(open({ ...env, STAGE: "production" }, ref, now));
  await assert.rejects(open(env, ref, ref.expires));
  bytes[30] ^= 1;
  await assert.rejects(open(env, ref, now));
  assert.deepEqual(await prune(env, [ref], ref.expires), []);
  assert.equal(values.size, 0);
});

test("contract: an unavailable Core can still page the operator and a failed delivery is retried by id", async () => {
  const state = new Map(), sent = [];
  const storage = { get: k => state.get(k), transaction: fn => fn(storage), put(k, v) {
    for (const [key, value] of Object.entries(typeof k === "string" ? { [k]: v } : k))
      state.set(key, structuredClone(value));
  } };
  const env = { STAGE: "local", LAND: land, OPS: { health: () => { throw Error("offline"); } },
    ALERTS: { send(event) { sent.push(event.id); if (sent.length === 1) throw Error("retry"); } } };
  const desk = new Desk({ storage }, env);
  await assert.rejects(desk.sample(), /retry/);
  assert.deepEqual((await desk.sample()).alerts, ["unreachable"]);
  await desk.sample();
  assert.equal(sent.length, 2);
  assert.equal(sent[1], sent[0]);
  assert.equal(state.get("pending").length, 0);
  const row = report();
  env.OPS.health = () => row;
  assert.deepEqual(warnings(await desk.health(), now), ["spend-unconfigured"]);
  env.SPENDING = "global";
  assert.deepEqual(warnings(await desk.health(), now), []);
  row.players = row.limits.seats;
  assert.deepEqual(warnings(await desk.health(), now), ["full"]);
  row.players = 0;
  row.reviewId = "b".repeat(64);
  assert.deepEqual(warnings(await desk.health(), now), ["spend-unconfigured"]);
  delete row.reviewId;
  row.monthly.spentMicros = 2;
  assert.equal((await desk.health()).spending, "land");
  assert.deepEqual(warnings(row, now), ["spend-stale"]);
  assert.deepEqual((await desk.sample()).alerts, ["spend-stale", "backup-failed"]);
});
