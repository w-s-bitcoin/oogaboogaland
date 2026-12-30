// One private Worker and SQLite journal per environment and land. The named
// entrypoints are distinct capabilities. Never forward them through fetch.
import { DurableObject, WorkerEntrypoint } from "cloudflare:workers";
import { open, prune, seal } from "./vault.js";

const interval = 15 * 60000;
const keep = 64;
const actions = new Set(["limits", "monthly", "stop", "drain", "resume", "revoke"]);
const desk = env => env.DESK.getByName(env.STAGE + "/" + env.LAND);
const scope = env => ({ stage: env.STAGE, land: env.LAND });
const summary = ({ id, release, at, expires, digest }) => ({ id, release, at, expires, digest });
const target = row => ({ stage: row.stage, land: row.land, release: row.release, revision: row.revision });

// Plain records only. Release each RPC wrapper as soon as the copy arrives.
async function read(call) {
  const result = await call;
  result?.[Symbol.dispose]?.();
  return result;
}

function checkTarget(env, ref) {
  if (ref?.stage !== env.STAGE || ref.land !== env.LAND || !/^[0-9a-f]{64}$/.test(ref.release) ||
      !Number.isSafeInteger(ref.revision)) throw Error("Wrong operator target");
}

export function warnings(row, now, previous) {
  if (!row.release) return ["unreachable"];
  const codes = [];
  if (!row.routed) codes.push("unrouted");
  if (row.mode !== "open") codes.push(row.mode);
  if (row.revoked.includes(row.release)) codes.push("revoked");
  if (row.usage.until > now) codes.push("overload");
  for (const name of ["errors", "denied", "dropped"])
    if (row[name] > (previous?.[name] || 0)) codes.push(name);
  if (row.players >= row.limits.seats) codes.push("full");
  for (const [key, cap] of Object.entries(row.monthly)) {
    if (row.period[key] >= cap || row.period.exhausted === key) codes.push(key + "-limit");
    else if (row.period[key] >= cap * 0.8) codes.push(key + "-warning");
  }
  if (row.monthly.spentMicros === undefined) codes.push("spend-unconfigured");
  else if (!row.period.reportedAt || now - row.period.reportedAt > interval) codes.push("spend-stale");
  return codes;
}

export class Desk extends DurableObject {
  async health() {
    const { LAND, STAGE, OPS } = this.env;
    try {
      const row = await read(OPS.health(LAND, STAGE));
      if (row.land === LAND && row.release && row.period) return { ...row, stage: STAGE };
    } catch { /* Report a Core outage locally. */ }
    return { ...scope(this.env), reason: "unreachable", available: false, admitting: false };
  }
  async report() {
    const [status, state] = await Promise.all([this.health(), this.ctx.storage.get(["events", "refs", "monitor", "pending"])]);
    return { status, monitor: state.get("monitor") || null, events: state.get("events") || [],
      pending: state.get("pending")?.length || 0,
      archives: (state.get("refs") || []).filter(ref => ref.expires > Date.now()).map(summary) };
  }
  async record(event) {
    await this.ctx.storage.transaction(async tx => {
      const events = await tx.get("events") || [];
      events.push({ at: Date.now(), ...event });
      await tx.put("events", events.slice(-keep));
    });
  }
  async edit(input) {
    checkTarget(this.env, input);
    const { action, version, limits, month, spentMicros, measuredAt } = input;
    const ref = target(input);
    if (!actions.has(action) && action !== "spend") throw Error("Invalid action");
    const event = { ...ref, action, id: crypto.randomUUID() };
    await this.record({ ...event, result: "requested" });
    try {
      const row = await read(this.env.OPS.command({ ...ref, action, version, limits, month, spentMicros, measuredAt }));
      if (row.land !== ref.land || row.release !== ref.release) throw Error("Mismatched venue");
      await this.record({ ...event, result: "applied", revision: row.revision, mode: row.mode,
        ...(action === "revoke" ? { version } : {}),
        ...(action === "limits" || action === "monthly" ? { limits: row[action] } : {}) });
      return { ...row, stage: ref.stage };
    } catch {
      await this.record({ ...event, result: "unconfirmed" });
      throw Error("Read fresh land status before retrying");
    }
  }
  async verify(ref, current) {
    const data = await open(this.env, ref, Date.now());
    const result = this.env.SNAPSHOTS ?
      await read(this.env.SNAPSHOTS.verify(target(current), ref.generation, data.world)) :
      { saved: false, owners: 0 };
    // Never return game rows or blindly restore an old policy over a revocation.
    return { ...summary(ref), ...result, policy: { mode: data.mode, limits: data.limits,
      monthly: data.monthly, revoked: data.revoked } };
  }
  async inspect(input) {
    checkTarget(this.env, input);
    const refs = await this.ctx.storage.get("refs") || [];
    const ref = refs.find(r => r.id === input.id && r.digest === input.digest);
    if (!ref) throw Error("Unknown backup");
    const current = await this.health();
    if (current.release !== input.release || current.revision !== input.revision || !current.routed)
      throw Error("Stale recovery target");
    const result = await this.verify(ref, current);
    await this.record({ action: "verified", id: ref.id });
    return result;
  }
  async maintain(row, now, force) {
    const env = this.env, storage = this.ctx.storage;
    const prior = await storage.get("refs") || [];
    let refs = await prune(env, prior, now);
    if (refs.length !== prior.length) await storage.put("refs", refs);
    if (!row.routed || !row.release) return;
    if ((row.land === "valhodl" || row.land === "dsb") !== !!env.SNAPSHOTS)
      throw Error("Missing or unexpected native binding");
    const recent = refs.at(-1);
    const due = force || !recent || recent.at + interval <= now || recent.release !== row.release;
    const source = env.SNAPSHOTS ? await read(env.SNAPSHOTS.checkpoint(target(row), !due)) :
      { generation: "package", world: null };
    const valid = await prune(env, refs, now, source.generation);
    if (valid.length !== refs.length) await storage.put("refs", valid);
    if (!due && valid.length) return;
    // Reserve four manual slots per day in addition to the scheduled set.
    if (valid.length >= 100 || force && valid.filter(ref => ref.manual).length >= 4)
      throw Error("Backup capacity reached");
    const full = !due && env.SNAPSHOTS ? await read(env.SNAPSHOTS.checkpoint(target(row))) : source;
    const ref = await seal(env, now, row, full);
    ref.manual = force;
    try {
      await this.verify(ref, row);
      await storage.put("refs", [...valid, ref]);
    } catch {
      await prune(env, [ref], ref.expires);
      throw Error("Backup verification failed");
    }
    return summary(ref);
  }
  async sample(input) {
    if (input) checkTarget(this.env, input);
    if (this.sampling) throw Error("Sample in progress");
    this.sampling = true;
    try {
      const row = await this.health(), now = Date.now(), store = this.ctx.storage;
      if (input && (!row.routed || input.release !== row.release || input.revision !== row.revision))
        throw Error("Stale backup target");
      const last = await store.get("monitor");
      const alerts = warnings(row, now, last);
      let archive;
      try { archive = await this.maintain(row, now, !!input); }
      catch { alerts.push("backup-failed"); }
      const monitor = { at: now, alerts, errors: row.errors, denied: row.denied, dropped: row.dropped };
      const pending = await store.get("pending") || [];
      if (JSON.stringify(last?.alerts || []) !== JSON.stringify(alerts)) {
        const event = { ...scope(this.env), id: crypto.randomUUID(), at: now, alerts, previous: last?.alerts || [] };
        await this.record({ ...event, action: "alerts" });
        pending.push(event);
        if (pending.length > keep) pending.shift();
      }
      await store.put({ monitor, pending });
      // Keep the oldest undelivered event for retry. The receiver deduplicates by id.
      if (pending.length && this.env.ALERTS) {
        await this.env.ALERTS.send(pending[0]);
        await store.put("pending", pending.slice(1));
      }
      if (input && !archive) throw Error("Backup unavailable");
      return { ...monitor, archive };
    } finally { this.sampling = false; }
  }
}

export class LandObserver extends WorkerEntrypoint {
  report() { return read(desk(this.env).report()); }
}
export class LandManager extends WorkerEntrypoint {
  change(input) {
    if (!actions.has(input?.action)) throw Error("Invalid management action");
    return read(desk(this.env).edit(input));
  }
}
export class LandMeter extends WorkerEntrypoint {
  record(input) { return read(desk(this.env).edit({ ...input, action: "spend" })); }
}
export class LandRecovery extends WorkerEntrypoint {
  backup(ref) { checkTarget(this.env, ref); return read(desk(this.env).sample(ref)); }
  verify(input) { return read(desk(this.env).inspect(input)); }
}

export default {
  fetch() { return new Response(null, { status: 404 }); },
  async scheduled(event, env) { await read(desk(env).sample()); }
};
