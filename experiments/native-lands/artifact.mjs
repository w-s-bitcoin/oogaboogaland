// Only a reviewed OBL checkout reaches Wrangler. Freeze the complete Worker
// alongside the client so a rollback has no references to a later checkout.
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { Script } from "node:vm";
import { digest } from "../player-sdk/package.mjs";
import { bindings, build, retain } from "./build.mjs";
import { root, spec, write } from "./source.mjs";

export const json = file => JSON.parse(readFileSync(file, "utf8"));
const sha = /^[a-f0-9]{64}$/;
const hash = value => digest(JSON.stringify(value));
const get = (dir, path) => readFileSync(join(dir, path));

function files(dir, prefix = "") {
  return readdirSync(join(dir, prefix), { withFileTypes: true }).flatMap(entry => {
    const path = prefix + entry.name;
    if (entry.isDirectory()) return files(dir, path + "/");
    if (!entry.isFile()) throw Error("Expected regular release files");
    return path;
  }).sort();
}

export function checksum(dir) {
  return hash(files(dir).map(path => [path, digest(get(dir, path))]));
}

export function artifact(store, land, stage, id) {
  if (!sha.test(id)) throw Error("Missing release id");
  const dir = join(store, "artifacts", id);
  if (checksum(dir) !== id) throw Error("Changed release artifact");
  const receipt = json(join(dir, "receipt.json"));
  const config = json(join(dir, "wrangler.json"));
  const { pin, manifest } = receipt, binding = bindings(land, stage);
  if (receipt.stage !== stage || manifest.land !== land || pin.land !== land ||
      pin.source !== manifest.source || hash(receipt.binding) !== hash(binding) ||
      config.name !== binding.assets.service || config.main !== "./service.js" ||
      config.workers_dev !== false || config.preview_urls !== false ||
      hash(json(join(dir, "public/current.json"))) !== hash(manifest))
    throw Error("Mismatched native deployment");
  return { dir, id, ...receipt };
}

export function compile(config, tmp) {
  const out = join(tmp, "compiled");
  // No App credential or cloud deploy token is needed by the compiler.
  const env = { PATH: process.env.PATH, HOME: tmp, CI: "1", WRANGLER_SEND_METRICS: "false",
    WRANGLER_LOG_PATH: join(tmp, "logs") };
  execFileSync(process.execPath, [join(root, "worker/node_modules/wrangler/bin/wrangler.js"),
    "deploy", "--dry-run", "--config", config, "--outdir", out], { env, cwd: tmp, timeout: 90000 });
  return get(out, "service.js").toString().replace(/^\/\/# sourceMappingURL=.*$/m, "");
}

function storeBundle(store, tmp, work, receipt, config, service, previous) {
  const out = join(tmp, "ready"), { manifest } = receipt;
  const prefix = "public/" + manifest.version + "/scene.";
  new Script(get(work, prefix + "js").toString(), { filename: "scene.js" });
  write(out, "public/current.json", manifest);
  for (const ext of ["js", "css"]) {
    const file = prefix + ext;
    mkdirSync(join(out, "public", manifest.version), { recursive: true });
    copyFileSync(join(work, file), join(out, file));
  }
  if (previous) retain(out, previous.dir, manifest);
  write(out, "service.js", service);
  write(out, "wrangler.json", { ...config, main: "./service.js" });
  write(out, "receipt.json", receipt);
  const id = checksum(out), dest = join(store, "artifacts", id);
  mkdirSync(join(store, "artifacts"), { recursive: true });
  if (!existsSync(dest)) renameSync(out, dest);
  return artifact(store, manifest.land, receipt.stage, id);
}

export function assemble(store, land, stage, checkout, expected, current, rollback) {
  const plan = spec(land);
  const tmp = mkdtempSync(join(store, "build-"));
  try {
    if (rollback) {
      return storeBundle(store, tmp, rollback.dir, json(join(rollback.dir, "receipt.json")),
        json(join(rollback.dir, "wrangler.json")), get(rollback.dir, "service.js").toString(), current);
    }
    const paths = [...plan.shared, "src/js/game-wire.js", "experiments/native-lands/state.js"];
    if (land === "dsb") paths.push("worker/src/rescue-routes.js");
    const contract = hash([plan.name, ...paths.map(path => [path, digest(get(checkout, path))])]);
    if (current && contract !== current.contract) throw Error("A shared contract changed. Coordinate with Core.");
    const dir = build(land, stage, expected, null, tmp, checkout);
    const receipt = json(join(dir, "receipt.json")), configPath = join(dir, "wrangler.json");
    const script = compile(configPath, tmp);
    return storeBundle(store, tmp, dir, { ...receipt, contract, worker: digest(script) },
      json(configPath), script, current);
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}
