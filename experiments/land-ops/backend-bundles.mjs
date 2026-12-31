// Freeze the exact local service, settings and game files together. A backend
// patch has its own version. It cannot install a new game, profile or schema.
import { copyFileSync, cpSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { checksum, compile, json } from "../native-lands/artifact.mjs";
import { build } from "../native-lands/build.mjs";
import { root, spec, write } from "../native-lands/source.mjs";
import { buildManaged } from "../land-host/managed.mjs";
import { digest } from "../player-sdk/package.mjs";
import { checkVersion, requireSDK, sdkRange, sdkVersion } from "../player-sdk/versions.mjs";
import { landCombat } from "../../worker/src/land-combat.js";
import { PROTOCOL } from "../../worker/src/land-room.js";

export const lands = ["breakwater", "valhodl", "dsb"];
export const hash = data => digest(JSON.stringify(data));
const fileHash = (checkout, path) => digest(readFileSync(join(checkout, path)));

// Tie the environment-specific rebuild to the reviewed server and adapter
// sources, including generated data. The revision label alone cannot do this.
export function backendSource(checkout) {
  return hash([
    ...["worker/src", "worker/crowd", "worker/motion", "src/js"].map(path => checksum(join(checkout, path))),
    fileHash(checkout, "experiments/native-lands/state.js"),
    ...["land-host/managed.mjs", "native-lands/build.mjs", "native-lands/core.js", "native-lands/bindings.js", "land-ops/build.mjs",
      "land-ops/health.js", "land-ops/operator.js", "land-ops/vault.js"].map(path => fileHash(root, "experiments/" + path))
  ]);
}

function managed(tmp, dir, host, catalog, checkout) {
  const receipt = buildManaged(host, "breakwater", "local", tmp, "elastic-v1", 32, checkout);
  const { sites } = json(join(host, "games/releases.json"));
  const data = json(catalog);
  const slot = data.entries?.find?.(item => item.current.release.id === receipt.id)?.current;
  const row = Array.isArray(data) ? data.find(r => r.id === receipt.id) : slot?.release;
  if (new URL(sites.chamber).hostname !== "127.0.0.1" || !row?.rooms || row.roomURL || row.three !== receipt.three ||
      row.file !== receipt.file || row.origin !== receipt.origin || !row.duels ||
      !row.voice || !Number.isSafeInteger(row.primaryCombat) || (slot &&
        (slot.roomProtocol !== PROTOCOL || slot.primaryCombat !== row.primaryCombat || !slot.version)))
    throw Error("Expected the matching local Breakwater room catalog");
  const sdk = slot ? slot.version : sdkVersion;
  requireSDK(row.sdk, sdk);
  const combat = landCombat(row.primaryCombat);
  const client = { protocol: PROTOCOL, sdk, three: receipt.three, range: sdkRange(row.sdk), combat: combat.version,
    wire: fileHash(checkout, "worker/src/land-wire.js"), rules: fileHash(checkout, "worker/src/land-combat.js"),
    profile: hash(combat), roster: receipt.seats, arena: row.duels };
  mkdirSync(join(dir, "games"));
  const file = join("games", receipt.file);
  copyFileSync(join(host, file), join(dir, file));
  if (fileHash(dir, file) !== receipt.version) throw Error("Breakwater changed during packaging");
  return { source: tmp, receipt: { ...receipt, chamber: sites.chamber, arena: row.duels, combat: combat.version }, client };
}

function native(tmp, dir, land, checkout) {
  const source = build(land, "local", null, null, tmp, checkout);
  const receipt = json(join(source, "receipt.json"));
  const client = { protocol: spec(land).name, client: receipt.manifest.client,
    wire: fileHash(checkout, "src/js/game-wire.js"), state: fileHash(checkout, "experiments/native-lands/state.js") };
  cpSync(join(source, "public"), join(dir, "public"), { recursive: true });
  return { source, receipt, client };
}

export function freeze(tmp, out, land, { host, catalog, checkout }) {
  const dir = join(out, land);
  mkdirSync(tmp);
  mkdirSync(dir);
  const { source, receipt, client } = land === "breakwater" ?
    managed(tmp, dir, host, catalog, checkout) : native(tmp, dir, land, checkout);
  const path = join(source, "wrangler.json"), bundle = compile(path, tmp);
  const config = { ...json(path), main: "./service.js" };
  if (config.workers_dev !== false || config.preview_urls !== false || config.d1_databases ||
      config.routes || config.limits.cpu_ms !== 50) throw Error("Unexpected service configuration");
  write(dir, "service.js", bundle);
  write(dir, "wrangler.json", config);
  write(dir, "receipt.json", receipt);
  const game = receipt.manifest?.version || receipt.version;
  return { worker: digest(bundle), files: checksum(dir), game, client, migrations: config.migrations,
    contract: hash({ config, game, client, binding: receipt.binding }) };
}

export function frozen(base, land, pin) {
  if (!lands.includes(land) || !/^[a-f0-9]{64}$/.test(pin.id)) throw Error("Invalid backend pin");
  const folder = join(base, "releases", pin.id), dir = join(folder, land);
  const release = json(join(folder, "release.json"));
  if (hash(release) !== pin.id || release.version !== pin.version || release.stage !== "local")
    throw Error("Changed backend manifest");
  const entry = release.services[land];
  if (checksum(dir) !== entry.files) throw Error("Changed backend files for " + land);
  const receipt = json(join(dir, "receipt.json")), config = json(join(dir, "wrangler.json"));
  if (land === "breakwater") checkVersion(receipt.three);
  const bundle = readFileSync(join(dir, "service.js"), "utf8");
  if ((receipt.manifest?.land || receipt.id) !== land || receipt.stage !== "local" ||
      (receipt.manifest?.version || receipt.version) !== entry.game || digest(bundle) !== entry.worker)
    throw Error("Mismatched backend for " + land);
  return { dir, target: dir, config, bundle, receipt, entry };
}
