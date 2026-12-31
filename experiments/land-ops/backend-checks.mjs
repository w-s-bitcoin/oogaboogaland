// Offline checks run against the compiled services. Only the fixture supplies
// accounts. No generated code or land HTML executes in the operator process.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { enter, event, serviceFixture, stopped } from "../native-lands/service-fixture.mjs";
import { digest } from "../player-sdk/package.mjs";
import { warnings } from "./health.js";

export function contracts(affected, tmp, checkout) {
  const files = ["movement-directory", "movement-authority", "partition-policy",
    "island-motion-partitioned", "linked-zones", "motion-batches", "game-host", "land-travel", "breakwater-pilot"];
  if (affected.includes("valhodl")) files.push("keep-progress", "keep-shipwars");
  if (affected.includes("dsb")) files.push("dsb-integration", "rescue-routes");
  const checks = [...files.map(name => "worker/test/" + name + ".test.mjs"),
    "experiments/land-host/elastic.test.mjs"];
  let log;
  try {
    log = execFileSync(process.execPath, ["--test", "--test-reporter=tap", ...checks], {
      cwd: checkout, timeout: 180000, maxBuffer: 8 * 1024 * 1024, encoding: "utf8",
      env: { PATH: process.env.PATH, HOME: tmp, CI: "1", WRANGLER_SEND_METRICS: "false" }
    });
  } catch (error) {
    const failures = error.stdout?.split("\n").filter(line => /^not ok |^# (?:Error|SyntaxError)|^  error:/.test(line));
    if (!failures?.length) throw error;
    throw Error("Candidate checks failed\n" + failures.slice(0, 20).join("\n"));
  }
  const passed = Number(log.match(/^# pass (\d+)$/m)?.[1]);
  if (!passed || !["fail", "cancelled", "skipped", "todo"].every(name => log.includes("# " + name + " 0\n")))
    throw Error("Incomplete backend contract results");
  return { checks, passed };
}

export async function healthy(host) {
  const info = host.operations ? (await host.operations.report()).status : await host.status();
  if (info.release !== host.version || info.land !== host.land || !info.available || !info.admitting ||
      info.errors || info.dropped || (host.operations && !info.routed) ||
      await host.health() !== 204) throw Error("Unhealthy " + host.land + " backend");
  return info;
}

// Always take a fresh Core reading. A configured meter must also have
// reported since activation, even if the game digest stayed the same.
export async function canary(host, since) {
  const info = await healthy(host);
  const now = Date.now(), alerts = warnings(info, now);
  if (alerts.length) throw Error("Breakwater rollout paused: " + alerts.join(", "));
  const global = info.spending === "global" && info.monthly.spentMicros === undefined;
  const measuredAt = global ? now : info.period.reportedAt;
  if (!Number.isSafeInteger(since) || measuredAt < since || measuredAt > now)
    throw Error("Measure the current Breakwater backend first");
  if (global) return { spending: "global", measuredAt, players: info.players };
  return { spending: "land", measuredAt, spentMicros: info.period.spentMicros,
    cap: info.monthly.spentMicros, players: info.players };
}

export async function boot(artifact, tmp, inspect = true, operations = false) {
  mkdirSync(tmp, { recursive: true });
  // Bind the actual Core and private operations Workers on a running pilot.
  // Compiled modules are read into memory. Keep only the persistent data.
  const operatorDir = operations && mkdtempSync(join(tmp, "operator-"));
  let start;
  try {
    start = serviceFixture({ ...artifact, tmp, operations, operatorDir, streamPackage: true });
  } finally { if (operatorDir) rmSync(operatorDir, { recursive: true, force: true }); }
  const host = await start();
  try {
    if (!host.native) await host.upload();
    if (inspect) await healthy(host);
    else {
      const info = await host.status();
      if (info.land !== host.land || info.release !== host.version) throw Error("Unexpected running service");
    }
    return host;
  } catch (error) { await host.stop(); throw error; }
}

async function exercise(host) {
  const response = await host.asset();
  assert.equal(response.status, 200);
  if (host.native) assert.equal((await response.json()).version, host.version);
  else assert.equal(digest(new Uint8Array(await response.arrayBuffer())), host.version);
  const players = [];
  try {
    for (const id of [101, 102]) players.push(await enter(host, id));
    assert.equal((await host.status()).players, 2);
    if (!host.native) {
      const [one, two] = players;
      const pose = Array(31).fill(0);
      pose[0] = 15;
      const seen = event(two.ws, "message", e => {
        const m = JSON.parse(e.data);
        return m.type === "pose" && m.id === one.seat && m.data[0] === pose[0];
      }, "movement on the compiled backend");
      one.ws.send(JSON.stringify(pose));
      await seen;
    }
    await healthy(host);
    const closed = players.map(stopped);
    const [result] = await Promise.all([host.change("stop"), ...closed]);
    assert.equal(result.players, 0);
    assert.equal((await host.change("resume")).admitting, true);
  } finally {
    for (const player of players) {
      player.link?.close();
      player.ws.close();
    }
  }
}

// One writer at a time. Change a saved world on the new code, then open the
// same SQLite files on the old code. A rollback must retain the later writes.
export async function rehearse(tmp, previous, candidate) {
  const run = async (artifact, action) => {
    const host = await boot(artifact, tmp);
    try { await action(host); } finally { await host.stop(); }
  };
  const check = async (host, count) => {
    assert.equal((await host.status()).limits.requests, 321);
    if (host.native) {
      const saved = JSON.parse(await host.game.readWorld());
      assert.equal(host.land === "valhodl" ? saved.boats : saved.companions, count);
    }
  };
  await run(previous || candidate, async host => {
    if (host.native) await host.game.seedWorld();
    assert.equal((await host.change("limits", { limits: { requests: 321 } })).limits.requests, 321);
  });
  await run(candidate, async host => {
    await check(host, 2);
    if (host.native) assert.ok(await host.game.change());
    await exercise(host);
    assert.equal((await host.change("limits", { limits: { joins: 37 } })).limits.joins, 37);
  });
  await run(previous || candidate, async host => {
    await check(host, 1);
    assert.equal((await host.status()).limits.joins, 37);
    await exercise(host);
  });
}
