// Produce an operator-owned service from the exact Web release. No deploy,
// uploading, owner commands or credentials. Put the output outside play/.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { landHeaders, landOrigin } from "../player-sdk/land-server.mjs";
import { checkVersion } from "../player-sdk/versions.mjs";
import { requireThreeClear } from "../player-sdk/three-maintenance.mjs";
import { releaseDigest, roomBinding } from "../../worker/src/land-binding.js";
import { rosterSize } from "../../worker/src/land-scaling.js";

const read = file => JSON.parse(readFileSync(file, "utf8"));
export function buildManaged(target, id, stage, dir, platform = "room-v1", seats) {
  if (!["local","staging","production"].includes(stage)) throw Error("Invalid stage");
  const elastic = rosterSize(platform);
  const distributed = elastic || platform === "partitioned-v1";
  if (platform !== "room-v1" && (!distributed || stage !== "local")) throw Error("Unsupported multiplayer platform");
  if (elastic ? !Number.isInteger(seats) || seats < 1 || seats > elastic : seats !== undefined)
    throw Error("Expected a valid seat limit for automatic scaling only");
  const games = join(target, "games");
  const { sites, releases } = read(join(games, "releases.json"));
  if (platform === "crowd-local" && new URL(sites.chamber).hostname !== "127.0.0.1")
    throw Error("Expected a loopback chamber for crowd tests");
  const row = releases.find(r => r.id === id);
  const version = row && releaseDigest(row);
  if (!version || row.origin !== landOrigin(sites, id)) throw Error("Missing pinned land");
  const three = checkVersion(row.three);
  if (stage !== "local") {
    const catalog = read(join(target, "catalog.json"));
    if (!sites.chamber.startsWith("https://") || sites.chamber !== catalog.chamber ||
        !catalog.releases.some(r => r.managed === true && !r.roomURL && r.reviewId && r.repository &&
          r.id === id && r.file === row.file && r.origin === row.origin)) throw Error("Reviewed account catalog required");
  }
  const body = readFileSync(join(games, row.file));
  if (createHash("sha256").update(body).digest("hex") !== version) throw Error("Changed package");
  mkdirSync(dir, { recursive: true });
  const write = (path, data) => writeFileSync(join(dir, path),
    typeof data === "string" ? data : JSON.stringify(data, null, 2) + "\n", { flag: "wx" });
  const spec = { id, version, origin: row.origin, file: row.file, bytes: body.length, headers: landHeaders(sites.chamber) };
  const link = relative(dir, fileURLToPath(new URL("../../worker/src/managed-land.js", import.meta.url))).replaceAll("\\","/");
  const movement = JSON.stringify("./" + link.replace("managed-land.js", "land-movement.js"));
  const homes = JSON.stringify("./" + link.replace("managed-land.js", "land-homes.js"));
  write("service.js", [
    "import { managedRoom, managedAssets } from " + JSON.stringify("./" + link) + ";",
    ...(distributed ? [
      "import { LandMotion } from " + movement + ";",
      "export { LandDirectory, LandMovementOwner } from " + movement + ";"
    ] : []),
    ...(elastic ? [
      "import { LandHomes } from " + homes + ";",
      "export { LandSocketHome } from " + homes + ";"
    ] : []),
    "const spec = " + JSON.stringify(spec) + ";",
    "export class ManagedRoom extends managedRoom(spec.id, spec.version" +
      (distributed ? ", LandMotion" : "") + (elastic ? ", LandHomes" : "") + ") {}",
    "export default managedAssets(spec);", ""
  ].join("\n"));
  const name = "obl-" + stage + "-" + id;
  const bindings = [{ name: "ROOM", class_name: "ManagedRoom" }];
  const migrations = [{ tag: "v1", new_sqlite_classes: ["ManagedRoom"] }];
  if (distributed) {
    bindings.push({ name: "LAND_DIRECTORY", class_name: "LandDirectory" },
      { name: "MOVEMENT_OWNERS", class_name: "LandMovementOwner" });
    migrations.push({ tag: "v2", new_sqlite_classes: ["LandDirectory", "LandMovementOwner"] });
  }
  if (elastic) {
    bindings.push({ name: "LAND_HOMES", class_name: "LandSocketHome" });
    migrations.push({ tag: "v3", new_sqlite_classes: ["LandSocketHome"] });
  }
  write("wrangler.json", {
    name, main: "./service.js", compatibility_date: "2026-10-02", workers_dev: false, preview_urls: false,
    limits: { cpu_ms: 50 },
    r2_buckets: [{ binding: "PACKAGE", bucket_name: name }],
    services: [{ binding: "LAND_SESSIONS", service: "oogaboogaland-" + stage, entrypoint: "LandSessions" }],
    ...(distributed ? { vars: { LAND_MULTIPLAYER: platform, ...(elastic ? { LAND_SEATS: String(seats) } : {}) } } : {}),
    durable_objects: { bindings }, migrations
  });
  const receipt = { id, stage, version, platform, three, file: row.file, bytes: body.length, origin: row.origin,
    ...(elastic ? { seats } : {}),
    binding: { name: roomBinding(id), class_name: "ManagedRoom", script_name: name } };
  write("receipt.json", receipt);
  return receipt;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [target, id, stage, out, platform, seats] = process.argv.slice(2);
  if (stage==="staging" || stage==="production") await requireThreeClear();
  console.log(buildManaged(resolve(target), id, stage, resolve(out), platform, seats === undefined ? undefined : Number(seats)));
}
