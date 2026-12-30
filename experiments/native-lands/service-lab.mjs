// One real workerd per land. Only the lab entry imports the fixture. The
// archived service.js is the same Worker used for a scoped deployment.
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { nativeAsset } from "./gateway.js";
import { root, spec } from "./source.mjs";
import { digest } from "../player-sdk/package.mjs";
const { Miniflare, convertV4MiniflareOptions } = createRequire(join(root, "worker/package.json"))("miniflare");
const moduleOf = (path, contents = readFileSync(path, "utf8")) => ({ path, contents, type: "ESModule" });

export async function startService(release, storage) {
  const { dir, manifest, binding } = release;
  const source = readFileSync(join(dir, "service.js"), "utf8");
  if (digest(source) !== release.worker) throw Error("Wrong native service bytes");
  const runtime = new Miniflare(convertV4MiniflareOptions({
    host: "127.0.0.1", port: 0, cf: false, telemetry: { enabled: false },
    name: binding.assets.service, compatibilityDate: "2026-10-02",
    resourcePersistencePath: storage, modulesRoot: root,
    assets: { directory: join(dir, "public"), binding: "ASSETS", run_worker_first: true },
    durableObjects: { GAMES: { className: "NativeGame", useSQLite: true } },
    modules: [
      moduleOf(join(root, "check.js"), [
        'import service, { NativeGame as Base } from "./service.js";',
        'import { rehearsal } from "./experiments/native-lands/state-fixture.js";',
        'export class NativeGame extends rehearsal(Base) {',
        '  async checkpoint() { return this.save(Date.now()); }',
        '}',
        'export default service;'
      ].join("\n")),
      moduleOf(join(root, "service.js"), source),
      moduleOf(join(root, "experiments/native-lands/state-fixture.js")),
      moduleOf(join(root, "experiments/native-lands/state.js"))
    ]
  }));
  try {
    const namespace = await runtime.getDurableObjectNamespace("GAMES");
    const game = namespace.get(namespace.idFromName(spec(manifest.land).name));
    const assets = await runtime.getWorker();
    return { assets, game, stop: () => runtime.dispose() };
  } catch (error) { await runtime.dispose(); throw error; }
}

export async function checkAssets(host, release, retained) {
  const { manifest, binding } = release;
  const fetchAsset = file => nativeAsset(new Request("https://test.invalid/api/native-lands/" + manifest.land + "/" + file),
    { [binding.assets.binding]: host.assets });
  const response = await fetchAsset("current.json");
  if (response.status !== 200 || JSON.stringify(await response.json()) !== JSON.stringify(manifest))
    throw Error("Wrong live manifest for " + manifest.land);
  for (const pair of retained ? [manifest, retained.manifest] : [manifest]) {
    for (const [ext, field] of [["js", "script"], ["css", "style"]]) {
      const asset = await fetchAsset(pair.version + "/scene." + ext);
      if (asset.status !== 200 || "sha256-" + createHash("sha256").update(new Uint8Array(await asset.arrayBuffer())).digest("base64") !== pair[field])
        throw Error("Failed native asset check for " + manifest.land + " " + ext);
    }
  }
}

// Upgrade a populated world, then open its new checkpoint with the earlier
// service. No production state is read. The lab owns this temporary store.
export async function compatibility(store, next, current) {
  const storage = mkdtempSync(join(store, "compatibility-"));
  const run = async (release, populate, retained) => {
    const live = await startService(release, storage);
    try {
      await checkAssets(live, release, retained);
      if (populate) await live.game.populate();
      const before = await live.game.inspectWorld();
      if (next.manifest.land === "valhodl" ? before.boats !== 2 || !before.raiders :
          before.companions !== 2 || before.owners !== 2 || before.piles !== 2)
        throw Error("Checkpoint compatibility failed");
      if (!await live.game.checkpoint()) throw Error("Checkpoint write failed");
    } finally { await live.stop(); }
  };
  try {
    await run(current || next, true);
    await run(next, false, current);
    if (current) await run(current, false);
  } finally { rmSync(storage, { recursive: true, force: true }); }
}
