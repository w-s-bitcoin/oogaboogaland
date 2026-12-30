// Local backend operator. One writer controls an independent active Worker
// per land. No App, provider credentials, public route or remote deploy path.
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, rmdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { root, write } from "../native-lands/source.mjs";
import { json } from "../native-lands/artifact.mjs";
import { compareSDK } from "../player-sdk/versions.mjs";
import { backendSource, freeze, frozen, hash, lands } from "./backend-bundles.mjs";
import { boot, canary, contracts, rehearse } from "./backend-checks.mjs";
import { starterCheck } from "./backend-starter.mjs";
import { stagingPlan } from "./backend-staging.mjs";
import { requireThreeClear } from "../player-sdk/three-maintenance.mjs";

const store = join(root, "untracked/backend-releases/local");
const key = id => {
  if (typeof id !== "string" || !/^[a-f0-9]{64}$/.test(id)) throw Error("Supply the full backend digest");
  return id;
};
const pointer = (base, land) => join(base, land, "current.json");
function current(base, land) {
  if (!lands.includes(land)) throw Error("Choose breakwater, valhodl or dsb");
  const path = pointer(base, land);
  if (!existsSync(path)) return {};
  const state = json(path);
  if (state.land !== land || !state.active?.id) throw Error("Wrong active land");
  return state;
}
function approved(base, id) {
  const release = json(join(base, "releases", key(id), "release.json"));
  if (hash(release) !== id || release.stage !== "local") throw Error("Changed backend manifest");
  compareSDK(release.version, "0.0.0");
  if (json(join(base, "versions", release.version + ".json")).id !== id) throw Error("Unchecked release");
  return release;
}

// Neither a failed rehearsal nor an interrupted build publishes an approval.
async function prepare(base, options) {
  const { version, revision, checkout = root } = options;
  compareSDK(version, "0.0.0");
  if (!/^[0-9a-f]{40}$/.test(revision)) throw Error("Supply the reviewed source commit");
  const index = "versions/" + version + ".json";
  if (existsSync(join(base, index))) throw Error("Backend version already frozen");
  const tmp = mkdtempSync(join(base, "check-"));
  try {
    const services = {}, from = {}, affected = [], old = {}, source = backendSource(checkout);
    const out = join(tmp, "bundle");
    mkdirSync(out);
    for (const land of lands) {
      const state = current(base, land);
      if (state.highest && compareSDK(version, state.highest) <= 0) throw Error("Expected a newer backend");
      const entry = freeze(join(tmp, land), out, land, { ...options, checkout });
      services[land] = entry;
      from[land] = state.active?.id || null;
      if (state.active) {
        old[land] = frozen(base, land, state.active);
        if (old[land].entry.contract !== entry.contract)
          throw Error(land + " game, protocol, combat or storage changed. Coordinate a separate migration.");
      }
      if (entry.files !== old[land]?.entry.files) affected.push(land);
    }
    if (!affected.length) throw Error("No backend changes");
    const checks = contracts(affected, tmp, checkout);
    checks.starter = await starterCheck(join(tmp, "builder"), checkout);
    const tested = lands.filter(land => land === "breakwater" || affected.includes(land));
    const release = { stage: "local", version, revision, source, services, from, affected, tested, checks };
    const id = hash(release), pin = { version, id };
    write(out, "release.json", release);
    mkdirSync(join(tmp, "releases"));
    renameSync(out, join(tmp, "releases", id));
    for (const land of tested) {
      const candidate = frozen(tmp, land, pin);
      await rehearse(join(tmp, "storage", land), old[land], candidate);
    }
    if (backendSource(checkout) !== source) throw Error("Backend sources changed during rehearsal");
    mkdirSync(join(base, "releases"), { recursive: true });
    renameSync(join(tmp, "releases", id), join(base, "releases", id));
    write(base, index, pin);
    return { id, ...release };
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}

function save(base, land, state) {
  const path = randomUUID() + ".json", record = { ...state, land, at: new Date().toISOString() };
  write(base, land + "/history/" + path, record);
  write(base, land + "/" + path, record);
  renameSync(join(base, land, path), pointer(base, land));
  return record;
}

// Intended for one trusted local operator. Keep the lock until workerd releases
// the SQLite namespaces. An abandoned lock requires inspection before removal.
export function operator(base = store) {
  mkdirSync(base, { recursive: true });
  const lock = join(base, "lock"), running = new Map();
  mkdirSync(lock);
  let busy = false, closed = false;
  const exclusive = async fn => {
    if (closed || busy) throw Error("Backend operator unavailable");
    busy = true;
    try { return await fn(); } finally { busy = false; }
  };
  const start = async (land, artifact, inspect = true) => {
    const host = await boot(artifact, join(base, land, "runtime"), inspect, true);
    running.set(land, host);
    return host;
  };
  const active = async land => {
    const { active } = current(base, land);
    if (!active) throw Error("No active service");
    // A stopped or over-budget service must still be inspectable by an operator.
    return running.get(land) || start(land, frozen(base, land, active), false);
  };
  async function stop(land) {
    const host = running.get(land);
    if (host) await host.stop();
    running.delete(land);
  }
  async function change(action, land, id) {
    const state = current(base, land), { active: before } = state;
    key(id);
    if (action !== "promote" && before?.id !== id) throw Error("Stale active backend");
    if (action === "hold" || action === "resume") return save(base, land, { ...state, hold: action === "hold" });
    let next;
    if (action === "rollback") {
      if (!state.previous) throw Error("No compatible rollback target");
      next = { ...state, active: state.previous, previous: null, rejected: id, observation: null };
    } else if (action === "promote") {
      const release = approved(base, id), { version } = release;
      if (before?.id === id) return state;
      if (state.hold) throw Error("Land is on hold");
      if (state.highest && compareSDK(version, state.highest) <= 0) throw Error("Rejected or obsolete backend");
      if ((before?.id || null) !== release.from[land]) throw Error("Active backend changed since rehearsal");
      if (!release.affected.includes(land) || !release.tested.includes(land)) throw Error("Land is unaffected");
      let observation = null;
      if (land !== "breakwater") {
        const pilot = current(base, "breakwater");
        const expected = release.affected.includes("breakwater") ? id : release.from.breakwater;
        if (pilot.active?.id !== expected || pilot.hold) throw Error("Breakwater must be active and clear first");
        observation = await canary(await active("breakwater"), pilot.activatedAt);
      }
      next = { active: { id, version }, previous: before || null, highest: version, hold: false, observation };
    } else throw Error("Invalid backend action");
    const target = frozen(base, land, next.active);
    if (before && approved(base, before.id).services[land].contract !== target.entry.contract)
      throw Error("Incompatible replacement");
    const host = running.get(land);
    if (host && (await host.status()).players) throw Error("Drain players before replacement");
    await stop(land);
    try {
      await start(land, target, action !== "rollback");
      return save(base, land, { ...next, activatedAt: Date.now() });
    } catch (error) {
      await stop(land);
      if (host) await start(land, frozen(base, land, before), false);
      throw error;
    }
  }
  // Only the local lab supplies readings here. Live meters use LandMeter.
  async function observe(id, cap, spentMicros, measuredAt) {
    const pilot = current(base, "breakwater");
    if (pilot.active?.id !== key(id) || !Number.isSafeInteger(cap) || cap <= 0 ||
        !Number.isSafeInteger(spentMicros) || spentMicros < 0 ||
        !Number.isSafeInteger(measuredAt) || measuredAt < pilot.activatedAt || measuredAt > Date.now())
      throw Error("Expected a current Breakwater reading");
    const host = await active("breakwater"), { report, call } = host.operations;
    const info = (await report()).status;
    if (!info.routed || info.release !== host.version) throw Error("Unrouted Breakwater");
    const { land, stage, revision, release } = info, ref = { land, stage, revision, release };
    if (info.monthly.spentMicros !== undefined && info.monthly.spentMicros !== cap)
      throw Error("A meter reading cannot change the spending cap");
    await call("Meter", "record", { ...ref, month: info.period.month, measuredAt, spentMicros });
    if (info.monthly.spentMicros !== cap)
      await call("Manager", "change", { ...ref, action: "monthly", limits: { spentMicros: cap } });
    return canary(host, pilot.activatedAt);
  }
  async function staging(land, id, host) {
    const release = approved(base, id), state = current(base, land), pilot = current(base, "breakwater");
    if (state.active?.id !== id || state.hold || !release.affected.includes(land) ||
        pilot.active?.id !== (release.affected.includes("breakwater") ? id : release.from.breakwater) || pilot.hold)
      throw Error("Rehearse the active release on Breakwater and the selected land first");
    const observation = await canary(await active("breakwater"), pilot.activatedAt);
    return stagingPlan(base, release, frozen(base, land, state.active), { id, land, host, observation });
  }
  // One invocation advances at most one native land. A held sibling can
  // catch up later, after its operator releases the hold.
  async function advance(id) {
    const release = approved(base, id);
    for (const land of release.affected) {
      if (land === "breakwater") continue;
      const state = current(base, land);
      if (state.active?.id !== id && !state.hold && state.rejected !== id)
        return change("promote", land, id);
    }
    return { id, status: "No eligible land" };
  }
  // Recheck the pilot before every switch. A later failure leaves completed
  // switches recorded, so a retry starts with the remaining services.
  async function rollout(id) {
    const release = approved(base, id), promoted = [], held = [];
    for (const land of release.affected) {
      const state = current(base, land);
      if (state.active?.id === id) continue;
      if (state.hold || state.rejected === id) {
        held.push(land);
        if (land === "breakwater") break;
        continue;
      }
      if (running.has(land) && (await running.get(land).status()).players) {
        held.push(land);
        if (land === "breakwater") break;
        continue;
      }
      await change("promote", land, id);
      promoted.push(land);
      if (land === "breakwater") return { id, promoted, held, status: "Observe Breakwater" };
    }
    return { id, promoted, held, status: held.length ? "Waiting" : "Complete" };
  }
  return {
    prepare: options => exclusive(() => prepare(base, options)),
    observe: (...args) => exclusive(() => observe(...args)),
    change: (...args) => exclusive(() => change(...args)),
    advance: id => exclusive(() => advance(id)),
    rollout: id => exclusive(() => rollout(id)),
    staging: (...args) => exclusive(() => staging(...args)),
    active: land => exclusive(() => active(land)),
    status: () => Object.fromEntries(lands.map(land => [land, current(base, land)])),
    close: () => exclusive(async () => {
      for (const land of lands) await stop(land);
      closed = true;
      rmdirSync(lock);
    })
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [action, ...args] = process.argv.slice(2), op = operator();
  try {
    let result;
    if (action === "prepare" && args.length === 4) {
      const [version, revision, host, catalog] = args;
      result = await op.prepare({ version, revision, host: resolve(host), catalog: resolve(catalog) });
    } else if (action === "status" && !args.length) result = op.status();
    else if (action === "observe" && args.length === 4) result = await op.observe(args[0], ...args.slice(1).map(Number));
    else if (action === "rollout" && args.length === 1) result = await op.rollout(args[0]);
    else if (action === "staging-plan" && args.length === (args[0] === "breakwater" ? 3 : 2)) {
      if (args[0] === "breakwater") await requireThreeClear();
      result = await op.staging(args[0], args[1], args[2] && resolve(args[2]));
    }
    else if (action === "advance" && args.length === 1) result = await op.advance(args[0]);
    else if (args.length === 2) result = await op.change(action, ...args);
    else throw Error("Use prepare <version> <commit> <host> <catalog>, status, rollout|advance <digest>, observe <digest> <cap> <spent> <measured-ms>, staging-plan <land> <digest> [host] or promote|hold|resume|rollback <land> <digest>");
    console.log(JSON.stringify(result, null, 2));
  } finally { await op.close(); }
}
