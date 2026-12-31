// Only local workerd, using Wrangler's existing Miniflare installation. Each
// invocation can restart against the same private SQLite-backed namespaces.
import { createRequire } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { build } from "./build.mjs";
import { spec, output, root } from "./source.mjs";
import { archive, migrate } from "./migration.mjs";
const { Miniflare, convertV4MiniflareOptions } = createRequire(join(root, "worker/package.json"))("miniflare");

// Both trusted host trees use static relative imports. Supply the actual modules
// to workerd so the lab needs neither a bundler nor network module resolution.
export function rehearsalModules(script) {
  const files = new Map([[join(root, "rehearsal.js"), script]]);
  for (const [path, contents] of files) {
    if (path.endsWith(".json")) continue;
    for (const [, dep] of contents.matchAll(/\b(?:from|import)\s*["'](\.{1,2}\/[^"'\n]+\.js(?:on)?)["']/g)) {
      const file = resolve(dirname(path), dep);
      if (!files.has(file)) files.set(file, readFileSync(file, "utf8"));
    }
  }
  // Wrangler normally resolves the generated JSON imports before workerd.
  return Array.from(files, ([path, contents]) => ({ type: "ESModule", path,
    contents: path.endsWith(".json") ? "export default " + JSON.stringify(JSON.parse(contents)) :
      contents.replace(/(\.json") with \{ type: "json" \}/g, "$1") }));
}

export async function localWorld(land, dir, action) {
  const { name } = spec(land);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const temp = await mkdtemp(join(dir, "build-"));
  let runtime;
  try {
    const service = build(land, "local", null, null, temp);
    const entry = "./" + relative(root, join(service, "worker/src/service.js")).replaceAll("\\", "/");
    runtime = new Miniflare(convertV4MiniflareOptions({
      cf: false, telemetry: { enabled: false },
      name: "rehearsal-" + land, host: "127.0.0.1", port: 0, compatibilityDate: "2026-10-02",
      resourcePersistencePath: join(dir, "storage"), modulesRoot: root,
      bindings: { NATIVE_TRANSFER: "rehearsal" },
      durableObjects: { CORE: { className: "Core", useSQLite: true }, LAND: { className: "Land", useSQLite: true } },
      modules: rehearsalModules([
        'import { GameHost } from "./worker/src/game-host.js";',
        'import { transferable } from "./experiments/native-lands/state.js";',
        'import { rehearsal } from "./experiments/native-lands/state-fixture.js";',
        'import { NativeGame } from ' + JSON.stringify(entry) + ';',
        'export class Core extends rehearsal(transferable(GameHost, "core")) {}',
        'export class Land extends rehearsal(NativeGame) {}',
        'export default { fetch() { return new Response(null, { status: 404 }); } };'
      ].join("\n"))
    }));
    const stub = async key => {
      const ns = await runtime.getDurableObjectNamespace(key);
      const host = ns.get(ns.idFromName(name));
      return {
        async transfer(...args) {
          const result = await host.transferResult(...args);
          if (result.error) throw Error(result.error);
          return result.value;
        },
        populate: (...args) => host.populate(...args),
        inspectWorld: () => host.inspectWorld(),
        recover: (...args) => host.recover(...args),
        fetch: (url, options) => host.fetch(url, options),
        change: () => host.change(),
        forgetAccount: (...args) => host.forgetAccount(...args),
        lobby: () => host.lobby()
      };
    };
    const pair = { core: await stub("CORE"), land: await stub("LAND") };
    const backups = join(dir, "backups");
    // Miniflare presents RPC values through proxies tied to this runtime.
    const result = await action(pair, (from, op, hash) => migrate(pair, backups, from, op, hash));
    return result === undefined ? undefined : JSON.parse(JSON.stringify(result));
  } finally {
    await runtime?.dispose();
    await rm(temp, { recursive: true, force: true });
  }
}

// Reconstruct an archive in a new isolated directory. No live routing switch
// can select this copy. Reboot workerd before inspecting the saved state.
export async function recover(land, dir, from, hash) {
  const snapshot = await archive(join(dir, "backups"), hash);
  if (snapshot.name !== spec(land).name || snapshot.from !== from) throw Error("Wrong backup");
  const isolated = await mkdtemp(join(dir, "recovery-"));
  await localWorld(land, isolated, pair => pair.core.recover(snapshot, hash));
  const world = await localWorld(land, isolated, pair => pair.core.inspectWorld());
  return { isolated, verified: hash, world };
}

export async function command(land, label, from, op, hash) {
  spec(land);
  if (!/^[a-z0-9][a-z0-9-]{0,48}$/.test(label || "") || !["core", "land"].includes(from))
    throw Error("Use <valhodl|dsb> <rehearsal-name> <core|land> <operation> [backup SHA-256]");
  const dir = join(output, "rehearsals", land, label);
  if (op === "recover") return recover(land, dir, from, hash);
  return localWorld(land, dir, async (pair, move) => {
    if (op === "seed" && from === "core") return pair.core.populate();
    if (op === "inspect") return pair[from].inspectWorld();
    return move(from, op, hash);
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  command(...process.argv.slice(2)).then(result => console.log(JSON.stringify(result, null, 2)))
    .catch(error => { console.error(error.message); process.exitCode = 1; });
}
