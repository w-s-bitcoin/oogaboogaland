// Operator commands for a reviewed native land. No island build, account
// migration, cutover flag, owner workflow or GitHub write is part of deployment.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, rmdirSync, unlinkSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { artifact, assemble, json } from "./artifact.mjs";
import { bindings, checkPin } from "./build.mjs";
import { newer } from "./intake.mjs";
import { compatibility } from "./service-lab.mjs";
import { confirmedOwner, output, root, sourceFiles, sourceId, spec, write } from "./source.mjs";

const directory = (base, land, stage) => {
  bindings(land, stage);
  return join(base, stage, land);
};
const registry = join(output, "deployments");
export function status(land, stage, base = registry) {
  const store = directory(base, land, stage), path = join(store, "current.json");
  if (!existsSync(path)) return { land, stage };
  const record = json(path);
  if (record.land !== land || record.stage !== stage) throw Error("Wrong native deployment history");
  const current = artifact(store, land, stage, record.active);
  if (record.source !== current.pin.source || record.tag !== current.pin.tag ||
      record.worker !== current.worker || record.version !== current.manifest.version ||
      record.commit !== current.pin.commit) throw Error("Release history mismatch");
  return record;
}

function publish(store, release, live) {
  // Isolate Wrangler's caches and logs from the immutable archive. Only the
  // explicitly approved upload receives the account binding and deploy token.
  const tmp = mkdtempSync(join(store, "upload-"));
  try {
    cpSync(release.dir, join(tmp, "artifacts", release.id), { recursive: true });
    const { dir } = artifact(tmp, release.pin.land, release.stage, release.id);
    const env = { CI: "1", PATH: process.env.PATH, HOME: tmp, NO_COLOR: "1", WRANGLER_SEND_METRICS: "false",
      WRANGLER_LOG_PATH: join(tmp, "logs") };
    if (live) {
      env.CLOUDFLARE_API_TOKEN = process.env.CLOUDFLARE_API_TOKEN;
      env.CLOUDFLARE_ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID;
    }
    const args = [join(root, "worker/node_modules/wrangler/bin/wrangler.js"),
      "deploy", "--no-bundle", "--config", join(dir, "wrangler.json")];
    if (!live) args.push("--dry-run");
    const text = execFileSync(process.execPath, args, { cwd: dir, encoding: "utf8", timeout: 180000, env });
    if (!live) return;
    const id = text.match(/Current Version ID:\s*([a-f\d-]{36})/i)?.[1];
    if (!id) throw Error("Confirm the deployed Worker version before continuing");
    return id;
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}
function jsonAccount(stage) {
  const text = readFileSync(join(root, "wrangler." + stage + ".jsonc"), "utf8");
  return text.match(/"account_id"\s*:\s*"([a-f\d]{32})"/)?.[1];
}

export async function deploy(land, stage, expected, options = {}) {
  const { base = registry, checkout = root, rollback = false, apply = false } = options;
  const store = directory(base, land, stage), lock = join(store, "lock");
  mkdirSync(store, { recursive: true });
  mkdirSync(lock);
  try {
    const pending = join(store, "pending.json");
    if (existsSync(pending)) throw Error("Unconfirmed deployment. Reconcile pending.json first.");
    const old = status(land, stage, base);
    const current = old.active && artifact(store, land, stage, old.active);
    let prior;
    const owner = confirmedOwner(land, checkout);
    if (current && ["ownerId", "repositoryId", "repository"].some(k => current.pin[k] !== owner[k]))
      throw Error("Source ownership changed. Review the migration with Core.");
    if (rollback) {
      if (!old.previous || old.active !== expected) throw Error("Expected current release and a rollback target");
      prior = artifact(store, land, stage, old.previous);
      if (old.hold === prior.pin.tag) throw Error("Release held after rollback. Publish a newer tag.");
      if (prior.contract !== current.contract || prior.pin.repositoryId !== owner.repositoryId)
        throw Error("Incompatible rollback");
    } else {
      const plan = spec(land);
      const pin = checkPin(land, sourceId(plan, sourceFiles(plan, checkout)), expected, checkout);
      if (pin.prerelease !== false || !Number.isSafeInteger(pin.releaseId) || !Number.isSafeInteger(pin.assetId))
        throw Error("Expected an approved stable GitHub release");
      if (current && pin.tag === old.tag) {
        if (["source", "commit", "sha256", "releaseId", "assetId"].some(k => current.pin[k] !== pin[k]))
          throw Error("Release tag changed");
        return { ...old, status: "unchanged" };
      }
      if (!newer(pin.tag, old.hold || old.tag)) throw Error("Release held or obsolete. Publish a newer tag.");
    }
    const next = assemble(store, land, stage, checkout, expected, current, prior);
    if (stage === "production" && !rollback) {
      if (existsSync(join(directory(base, land, "staging"), "pending.json")))
        throw Error("Reconcile the pending staging release first");
      const tested = status(land, "staging", base);
      if (!tested.active || !tested.providerVersion || tested.source !== next.pin.source ||
          tested.version !== next.manifest.version || tested.commit !== next.pin.commit ||
          tested.worker !== next.worker || tested.tag !== next.pin.tag)
        throw Error("Stage these exact client and Worker bytes first");
    }
    await compatibility(store, next, current);
    publish(store, next, false);
    const record = { land, stage, service: next.binding.assets.service, active: next.id,
      previous: old.active || null, hold: rollback ? old.tag : null, tag: next.pin.tag,
      version: next.manifest.version, source: next.pin.source, worker: next.worker,
      commit: next.pin.commit, at: new Date().toISOString() };
    if (!apply) return { ...record, status: "checked" };
    if (stage !== "local") {
      if (checkout !== root || base !== registry) throw Error("Use the trusted deployment checkout");
      if (!process.env.CLOUDFLARE_API_TOKEN || !process.env.CLOUDFLARE_ACCOUNT_ID ||
          process.env.CLOUDFLARE_ACCOUNT_ID !== jsonAccount(stage))
        throw Error("Missing approved Cloudflare account");
      // An interrupted provider call has an unknown outcome. Never repeat it blindly.
      write(store, "pending.json", record);
      record.providerVersion = publish(store, next, true);
    }
    const id = randomUUID(), temp = "switch-" + id + ".json";
    write(store, "history/" + id + ".json", record);
    write(store, temp, record);
    renameSync(join(store, temp), join(store, "current.json"));
    if (stage !== "local") unlinkSync(pending);
    return { ...record, status: rollback ? "rolled back" : "deployed" };
  } finally { rmdirSync(lock); }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [op, land, stage, expected, flag] = process.argv.slice(2);
  try {
    if (!["status", "deploy", "rollback"].includes(op) || !stage || flag && flag !== "--apply")
      throw Error("Use status, deploy or rollback, then land and environment. Changes require --apply.");
    const result = op === "status" ? status(land, stage) :
      await deploy(land, stage, expected, { rollback: op === "rollback", apply: flag === "--apply" });
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    console.error("Native deployment stopped", error.status != null ? "Check the Worker build and deployment receipt" : error.message);
    process.exitCode = 1;
  }
}
