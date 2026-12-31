// Emits an unserved operator Worker with one journal, keyring and bucket per
// land. No route, upload, credentials, game namespace or production action.
import { existsSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { root, write } from "../native-lands/source.mjs";

export function buildOperator(land, stage, dir) {
  if (!["local", "staging", "production"].includes(stage) || typeof land !== "string" ||
      !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(land) || land.length > 48 || land.startsWith("world-"))
    throw Error("Choose an operator land and environment");
  if (existsSync(dir)) throw Error("Use a fresh operator directory");
  const name = "obl-ops-" + stage + "-" + land, service = "oogaboogaland-" + stage;
  const src = JSON.stringify("./" + relative(dir, join(root, "experiments/land-ops/operator.js")).replaceAll("\\", "/"));
  write(dir, "service.js", "export * from " + src + ";\nexport { default } from " + src + ";\n");
  const props = { stage, land };
  const services = [{ binding: "OPS", service, entrypoint: "LandOperations", props }];
  if (land === "valhodl" || land === "dsb") services.push({ binding: "SNAPSHOTS", service, entrypoint: "LandSnapshots", props });
  const config = {
    name, main: "./service.js", compatibility_date: "2026-10-02", workers_dev: false, preview_urls: false,
    limits: { cpu_ms: 100 }, vars: { LAND: land, STAGE: stage, SPENDING: "global" }, services,
    triggers: { crons: ["* * * * *"] },
    queues: { producers: [{ binding: "ALERTS", queue: "obl-ops-alerts-" + stage }] },
    r2_buckets: [{ binding: "ARCHIVES", bucket_name: name }],
    durable_objects: { bindings: [{ name: "DESK", class_name: "Desk" }] },
    migrations: [{ tag: "v1", new_sqlite_classes: ["Desk"] }]
  };
  write(dir, "wrangler.json", config);
  return config;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [land, stage, dir] = process.argv.slice(2);
  if (!dir) throw Error("Supply land, stage and a fresh directory");
  console.log(buildOperator(land, stage, resolve(dir)).name);
}
