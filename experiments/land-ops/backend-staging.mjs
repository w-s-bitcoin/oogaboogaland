// Build the private, environment-specific Worker and monitoring pair. A local
// rehearsal cannot deploy, mark staging healthy or create a production receipt.
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { buildManaged } from "../land-host/managed.mjs";
import { build } from "../native-lands/build.mjs";
import { checksum, compile, json } from "../native-lands/artifact.mjs";
import { root, write } from "../native-lands/source.mjs";
import { digest } from "../player-sdk/package.mjs";
import { backendSource, hash } from "./backend-bundles.mjs";
import { buildOperator } from "./build.mjs";

function managedService(tmp, host, previous) {
  if (!host) throw Error("Supply the reviewed account build");
  const dir = join(tmp, "managed"), land = "breakwater";
  const record = buildManaged(host, land, "staging", dir, "elastic-v1", previous.receipt.seats);
  const catalog = json(join(host, "catalog.json"));
  const row = catalog.releases.find(r => r.id === land);
  const client = previous.entry.client;
  if (row.primaryCombat !== client.combat || hash(row.duels) !== hash(client.arena) ||
      row.voice !== true || record.three !== client.three) throw Error("Staging room settings changed");
  // The installer embeds exactly one parent origin. The account build and
  // preview must otherwise contain byte-identical SDK and builder content.
  const bytes = readFileSync(join(host, "games", record.file));
  const meta = chamber => Buffer.from('<meta id="ooga-parent" name="ooga-parent" content="' + chamber + '">');
  const hosted = meta(catalog.chamber), start = bytes.indexOf(hosted);
  if (digest(bytes) !== record.version || start < 0 || bytes.indexOf(hosted, start + 1) >= 0 ||
      digest(Buffer.concat([bytes.subarray(0, start), meta(previous.receipt.chamber),
        bytes.subarray(start + hosted.length)])) !== previous.receipt.version)
    throw Error("Staging package differs from the rehearsed client");
  return { dir, record: { ...record, reviewId: row.reviewId, commit: row.commit, repository: row.repository } };
}

function nativeService(tmp, land, previous, checkout) {
  const dir = build(land, "staging", previous.receipt.manifest.source, null, tmp, checkout);
  const record = json(join(dir, "receipt.json")), { pin } = record;
  if (record.manifest.version !== previous.entry.game || pin.prerelease !== false ||
      !Number.isSafeInteger(pin.releaseId) || !Number.isSafeInteger(pin.assetId))
    throw Error("Expected the same approved stable native game");
  return { dir, record };
}

function worker(dir, out, tmp) {
  mkdirSync(tmp);
  const path = join(dir, "wrangler.json"), config = json(path);
  if (config.workers_dev !== false || config.preview_urls !== false || config.routes ||
      config.d1_databases || !config.durable_objects?.bindings?.length) throw Error("Expected a private Worker");
  const bundle = compile(path, tmp);
  write(out, "service.js", bundle);
  write(out, "wrangler.json", { ...config, main: "./service.js" });
  return { name: config.name, worker: digest(bundle), migrations: config.migrations };
}

export function stagingPlan(base, release, previous, { id, land, host, observation }, checkout = root) {
  if (release.source !== backendSource(checkout)) throw Error("Rehearse the current backend sources first");
  const tmp = mkdtempSync(join(base, "stage-"));
  try {
    const { dir, record } = land === "breakwater" ? managedService(tmp, host, previous) :
      nativeService(tmp, land, previous, checkout);
    const out = join(tmp, "out"), service = join(out, "service"), ops = join(tmp, "ops");
    const game = worker(dir, service, join(tmp, "compile-game"));
    if (hash(game.migrations) !== hash(previous.entry.migrations)) throw Error("Storage migrations changed");
    if (record.manifest) cpSync(join(dir, "public"), join(service, "public"), { recursive: true });
    else {
      mkdirSync(join(out, "package"));
      const path = join(out, "package", record.file);
      copyFileSync(join(host, "games", record.file), path);
      if (digest(readFileSync(path)) !== record.version) throw Error("Staging package changed");
    }
    write(service, "receipt.json", record);
    buildOperator(land, "staging", ops);
    const monitor = worker(ops, join(out, "operator"), join(tmp, "compile-ops"));
    if (backendSource(checkout) !== release.source) throw Error("Backend sources changed during staging build");
    const plan = { stage: "staging", status: "dry-run", land, id, version: release.version, revision: release.revision,
      game, monitor, observation, files: checksum(out) };
    write(out, "plan.json", plan);
    const parent = join(base, "staging", id, land);
    mkdirSync(parent, { recursive: true });
    const dest = join(parent, hash(plan));
    if (!existsSync(dest)) renameSync(out, dest);
    else if (checksum(out) !== checksum(dest)) throw Error("Changed staging plan");
    return { ...plan, directory: dest };
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}
