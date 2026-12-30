// Read-only release discovery. Nothing fetched here runs, publishes a PR or
// becomes a deployment input until the normal review accepts the tree and pin.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { Script } from "node:vm";
import { setTimeout as wait } from "node:timers/promises";
import { appCredentials } from "../land-host/lands-app.mjs";
import { digest } from "../player-sdk/package.mjs";
import { candidate, confirmedOwner, output, pinPath, prepare, root, spec } from "./source.mjs";

export function newer(tag, previous) {
  const parts = value => {
    if (!/^v(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/.test(value))
      throw Error("Automatic releases require vMAJOR.MINOR.PATCH");
    return value.slice(1).split(".").map(Number);
  };
  const next = parts(tag);
  if (!previous) return true;
  const last = parts(previous);
  return (next[0] - last[0] || next[1] - last[1] || next[2] - last[2]) > 0;
}

function syntax(review) {
  for (const path of review.changes) {
    if (!path.endsWith(".js")) continue;
    if (path.startsWith("worker/")) {
      const check = spawnSync(process.execPath, ["--check", "--input-type=module"], { input: review.files[path] });
      if (check.status !== 0) throw Error("Invalid module " + path);
    } else new Script(review.files[path], { filename: path });
  }
}

export async function scan(land, { checkout = root, store = output, credentials = appCredentials, request = fetch } = {}) {
  spec(land);
  const owner = confirmedOwner(land, checkout);
  const review = await candidate(land, { ...await credentials(), repository: owner.repository,
    ownerId: owner.ownerId, repositoryId: owner.repositoryId, latest: true }, request, checkout);
  const { pin, base, changes, coordinated } = review;
  const path = join(checkout, pinPath(land));
  if (existsSync(path)) {
    const current = JSON.parse(readFileSync(path, "utf8"));
    if (current.source !== base || current.repositoryId !== pin.repositoryId || current.ownerId !== pin.ownerId)
      throw Error("Checkout differs from the approved land");
    if (current.tag === pin.tag) {
      if (["commit", "sha256", "source", "releaseId", "assetId"].some(k => current[k] !== pin[k]))
        throw Error("Published tag or asset changed");
      return { land, tag: pin.tag, status: "current" };
    }
    if (!newer(pin.tag, current.tag)) throw Error("Older release requires manual review");
  } else newer(pin.tag);
  const parent = join(store, "review", land);
  const dir = join(parent, digest(JSON.stringify({ base, pin })));
  const status = coordinated.length ? "requires Core" : "awaiting review";
  if (!existsSync(dir)) {
    syntax(review);
    mkdirSync(parent, { recursive: true });
    const tmp = mkdtempSync(join(parent, "pending-"));
    try {
      prepare(review, join(tmp, "candidate"), checkout);
      renameSync(join(tmp, "candidate"), dir);
    } finally { rmSync(tmp, { recursive: true, force: true }); }
  }
  return { land, tag: pin.tag, status, dir, source: pin.source, changes, coordinated };
}

export async function poll(lands, options) {
  const results = [];
  for (const land of lands) {
    try { results.push(await scan(land, options)); }
    catch (error) {
      results.push({ land, status: "blocked", reason: error instanceof SyntaxError ||
        error.message.includes("://") ? "Check the release and connection" : error.message });
    }
  }
  return results;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [mode, chosen] = process.argv.slice(2);
  if (!["scan", "watch"].includes(mode)) throw Error("Use scan or watch and optionally a land");
  do {
    const results = await poll(chosen ? [chosen] : ["valhodl", "dsb"]);
    console.log(JSON.stringify(results, null, 2));
    if (mode === "scan") {
      if (results.some(row => row.status === "blocked")) process.exitCode = 1;
      break;
    }
    await wait(5 * 60000);
  } while (true);
}
