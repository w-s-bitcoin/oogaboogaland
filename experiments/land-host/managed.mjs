// Produce an operator-owned service from the exact Web release. No deploy,
// uploading, owner commands or credentials. Put the output outside play/.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { landHeaders, landOrigin } from "../player-sdk/land-server.mjs";
import { releaseDigest, roomBinding } from "../../worker/src/land-binding.js";

const read = file => JSON.parse(readFileSync(file, "utf8"));
export function buildManaged(target, id, stage, dir) {
  if (!["local","staging","production"].includes(stage)) throw Error("Invalid stage");
  const games = join(target, "games");
  const { sites, releases } = read(join(games, "releases.json"));
  const row = releases.find(r => r.id === id);
  const version = row && releaseDigest(row);
  if (!version || row.origin !== landOrigin(sites, id)) throw Error("Missing pinned land");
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
  write("service.js", [
    "import { managedRoom, managedAssets } from " + JSON.stringify("./" + link) + ";",
    "const spec = " + JSON.stringify(spec) + ";",
    "export class ManagedRoom extends managedRoom(spec.id, spec.version) {}",
    "export default managedAssets(spec);", ""
  ].join("\n"));
  const name = "obl-" + stage + "-" + id;
  write("wrangler.json", {
    name, main: "./service.js", compatibility_date: "2026-10-02", workers_dev: false, preview_urls: false,
    limits: { cpu_ms: 50 },
    r2_buckets: [{ binding: "PACKAGE", bucket_name: name }],
    services: [{ binding: "LAND_SESSIONS", service: "oogaboogaland-" + stage, entrypoint: "LandSessions" }],
    durable_objects: { bindings: [{ name: "ROOM", class_name: "ManagedRoom" }] },
    migrations: [{ tag: "v1", new_sqlite_classes: ["ManagedRoom"] }]
  });
  const receipt = { id, stage, version, file: row.file, bytes: body.length, origin: row.origin,
    binding: { name: roomBinding(id), class_name: "ManagedRoom", script_name: name } };
  write("receipt.json", receipt);
  return receipt;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [target, id, stage, out] = process.argv.slice(2);
  console.log(buildManaged(resolve(target), id, stage, resolve(out)));
}
