// OBL-side builds read only the reviewed checkout. Never run an owner's builder,
// npm scripts or Worker entry point. The land and Core have distinct configurations.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { pack } from "../../scripts/distribution-minify.mjs";
import { sceneBundle, sceneClientId } from "../../scripts/distribution-modules.mjs";
import { digest } from "../player-sdk/package.mjs";
import { confirmedOwner, output, pinPath, read, root, sourceFiles, sourceId, spec, write } from "./source.mjs";

const sri = text => "sha256-" + createHash("sha256").update(text).digest("base64");
export function bundle(plan, files) {
  const sources = plan.paths.filter(p => p.startsWith("src/"));
  const script = sceneBundle(plan.group, sources.filter(p => p.endsWith(".js")).map(p => files[p]), pack);
  const style = pack(sources.filter(p => p.endsWith(".css")).map(p => files[p]).join("\n\n"), "css");
  const client = sceneClientId(sources.map(p => p.slice(4)), path => files["src/" + path]);
  const manifest = { api: 1, land: plan.land, source: sourceId(plan, files), client, script: sri(script), style: sri(style) };
  return { script, style, manifest: { ...manifest, version: digest(JSON.stringify(manifest)) } };
}

function putAssets(dir, { manifest, script, style }) {
  const path = "public/" + manifest.version + "/scene.";
  write(dir, path + "js", script);
  write(dir, path + "css", style);
}

// Retain the previous immutable pair for a page that selected it just before a deployment.
export function retain(dir, previous, current) {
  const manifest = JSON.parse(readFileSync(join(previous, "public/current.json"), "utf8"));
  if (manifest.land !== current.land || !/^[a-f0-9]{64}$/.test(manifest.version)) throw Error("Wrong previous release");
  if (manifest.version === current.version) return;
  const path = join(previous, "public", manifest.version, "scene.");
  const script = readFileSync(path + "js", "utf8"), style = readFileSync(path + "css", "utf8");
  const { version, ...description } = manifest;
  if (digest(JSON.stringify(description)) !== version || sri(script) !== manifest.script || sri(style) !== manifest.style)
    throw Error("Previous release changed");
  putAssets(dir, { manifest, script, style });
}

export function bindings(land, stage) {
  const { name } = spec(land);
  if (!["local", "staging", "production"].includes(stage)) throw Error("Unknown deployment stage");
  const key = land.toUpperCase(), service = "obl-" + land + "-" + stage;
  return {
    assets: { binding: key + "_ASSETS", service },
    games: { name: key + "_GAMES", class_name: "NativeGame", script_name: service },
    // This is a separate opt-in after verifying the target storage.
    cutover: { [key + "_CUTOVER"]: name }
  };
}

export function checkPin(land, source, expected, checkout = root) {
  const owner = confirmedOwner(land, checkout);
  const pin = JSON.parse(readFileSync(join(checkout, pinPath(land)), "utf8"));
  if (pin.api !== 1 || pin.land !== land || pin.source !== source || source !== expected ||
      !["repository", "ownerId", "repositoryId"].every(k => owner[k] && owner[k] === pin[k]) ||
      !/^[a-f0-9]{40}$/.test(pin.commit) || !/^[a-f0-9]{64}$/.test(pin.sha256))
    throw Error("Reviewed source or owner changed");
  return pin;
}

export function build(land, stage = "local", expected, previous, dest = output, checkout = root) {
  const plan = spec(land), files = sourceFiles(plan, checkout), source = sourceId(plan, files);
  const binding = bindings(land, stage);
  const pin = stage === "local" && !expected ? null : checkPin(land, source, expected, checkout);
  const release = bundle(plan, files), { manifest } = release;
  const dir = join(dest, stage, land, manifest.version);
  if (existsSync(dir)) throw Error("Release already exists. Use a fresh build directory.");
  putAssets(dir, release);
  if (previous) retain(dir, previous, manifest);
  write(dir, "public/current.json", manifest);

  // Keep GameHost's hibernation and persistence implementation intact. Give its
  // registry just this game's rules. The other imports resolve to the OBL checkout.
  const host = join(dir, "worker/src");
  const link = path => JSON.stringify(relative(host, join(checkout, path)).replaceAll("\\", "/"));
  write(host, "game-host.js", readFileSync(join(checkout, "worker/src/game-host.js"), "utf8"));
  for (const module of ["protocol", "hunt-matches", "poker-hosting"]) {
    write(host, module + ".js", "export * from " + link("worker/src/" + module + ".js") + ";\n");
  }
  write(dir, "src/js/game-wire.js", "import " + link("src/js/game-wire.js") + ";\n");
  write(host, "games.js", [
    "import { " + plan.kind + " as game } from " + link("worker/src/games/" + plan.game + ".js") + ";",
    "const venue = " + JSON.stringify(plan.name) + ";",
    'if (game.venues.length !== 1 || game.id + ":" + game.venues[0] + ":v" + game.version !== venue) throw Error("Native game contract changed");',
    "export const kindOf = name => name === venue ? game : null;", ""
  ].join("\n"));
  write(host, "service.js", [
    'import { GameHost } from "./game-host.js";',
    'import { transferable } from ' + link("experiments/native-lands/state.js") + ';',
    'import { guarded, serveNative } from ' + link("worker/src/land-operations.js") + ';',
    'const version = ' + JSON.stringify(manifest.version) + ';',
    'export class NativeGame extends guarded(transferable(GameHost, "land"), ' + JSON.stringify(land) + ', version, true) {}',
    "export default { fetch(request, env) { return serveNative(request, env, " + JSON.stringify(plan.name) + ", version); } };", ""
  ].join("\n"));
  const valhodl = land === "valhodl";
  write(dir, "wrangler.json", {
    name: binding.assets.service, main: "./worker/src/service.js", compatibility_date: "2026-10-02",
    // The pinned local workerd predates the hosted redirect flag.
    compatibility_flags: stage === "local" ? [] : ["fetch_redirect_error"], workers_dev: false, preview_urls: false,
    assets: { directory: "./public", binding: "ASSETS", run_worker_first: true },
    limits: { cpu_ms: 50 },
    services: [{ binding: valhodl ? "VALHODL_RECORDS" : "DSB_ADMISSION",
      service: "oogaboogaland-" + stage, entrypoint: valhodl ? "ValhodlRecords" : "RescueAdmission" }],
    durable_objects: { bindings: [{ name: "GAMES", class_name: "NativeGame" }] },
    migrations: [{ tag: "v1", new_sqlite_classes: ["NativeGame"] }]
  });
  write(dir, "receipt.json", { stage, pin, manifest, binding });
  return dir;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [land, stage, expected, previous, dest] = process.argv.slice(2);
  console.log(build(land, stage, expected, previous && resolve(previous), dest && resolve(dest)));
}
