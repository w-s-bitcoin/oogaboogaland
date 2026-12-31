// Emit a private migration Worker and the exact temporary settings for the
// two reviewed deployments. The plan has no deploy, DNS or routing authority.
import { existsSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { artifact } from "./artifact.mjs";
import { bindings } from "./build.mjs";
import { output, root, spec, write } from "./source.mjs";

export function movePlan({ stage, land, release, core, from }, dir) {
  spec(land);
  const binding = bindings(land, stage);
  if (!["core", "land"].includes(from) || !/^[0-9a-f]{64}$/.test(release) || !/^[0-9a-f]{40}$/.test(core))
    throw Error("Select a source, reviewed release and Core commit");
  if (existsSync(dir)) throw Error("Use a fresh directory for the migration plan");
  const permit = { stage, land, release, core, from };
  const name = "obl-move-" + stage + "-" + land, scope = stage + "/" + land;
  const src = JSON.stringify("./" + relative(dir, join(root, "experiments/native-lands/move-operator.js")).replaceAll("\\", "/"));
  write(dir, "service.js", "export * from " + src + ";\nexport { default } from " + src + ";\n");
  const config = {
    name, main: "./service.js", compatibility_date: "2026-10-02", workers_dev: false, preview_urls: false,
    vars: { LAND: land, STAGE: stage, MOVE: permit },
    services: [{ binding: "STORES", service: "oogaboogaland-" + stage, entrypoint: "MigrationStores", props: permit }],
    durable_objects: { bindings: [{ name: "DESK", class_name: "MigrationDesk" }] },
    migrations: [{ tag: "v1", new_sqlite_classes: ["MigrationDesk"] }],
    r2_buckets: [{ binding: "ARCHIVES", bucket_name: name }]
  };
  write(dir, "wrangler.json", config);
  const settings = { core: { NATIVE_TRANSFER: scope, NATIVE_MOVE: permit }, land: { NATIVE_TRANSFER: scope },
    caller: { binding: "MOVE", service: name, entrypoint: "NativeMigration", props: permit },
    cutover: binding.cutover };
  write(dir, "settings.json", settings);
  return { config, settings };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [land, stage, id, core, from, dir] = process.argv.slice(2);
  spec(land);
  bindings(land, stage);
  const store = join(output, "deployments", stage, land);
  if (!dir) throw Error("Supply land, stage, artifact ID, Core commit, source and output directory");
  const { manifest } = artifact(store, land, stage, id);
  const plan = movePlan({ stage, land, release: manifest.version, core, from }, resolve(dir));
  console.log(JSON.stringify(plan.config.vars.MOVE));
}
