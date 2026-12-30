// A persistent local gateway. Only the land whose active receipt changes is
// restarted. This preview serves the same native asset routes as Core.
import { createServer } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { artifact } from "./artifact.mjs";
import { nativeAsset } from "./gateway.js";
import { startService, checkAssets } from "./service-lab.mjs";
import { output, spec } from "./source.mjs";

export function localGateway(base = join(output, "deployments")) {
  const hosts = new Map(), env = {}, pending = new Map();
  const load = async land => {
    spec(land);
    const store = join(base, "local", land), path = join(store, "current.json");
    if (!existsSync(path)) return;
    const { active } = JSON.parse(readFileSync(path, "utf8"));
    const old = hosts.get(land);
    if (old?.release.id === active) return old;
    const release = artifact(store, land, "local", active), key = release.binding.assets.binding;
    const start = async row => {
      const live = await startService(row, join(store, "game-data"));
      try { await checkAssets(live, row); }
      catch (error) { await live.stop(); throw error; }
      const next = { release: row, ...live };
      hosts.set(land, next);
      env[key] = live.assets;
      return next;
    };
    // Release the SQLite store before giving it to the next service.
    if (old) {
      delete env[key];
      hosts.delete(land);
      await old.stop();
    }
    try { return await start(release); }
    catch (error) {
      if (old) await start(old.release);
      throw error;
    }
  };
  const refresh = land => {
    if (!pending.has(land)) pending.set(land, load(land).finally(() => pending.delete(land)));
    return pending.get(land);
  };
  return {
    refresh,
    fetch: request => nativeAsset(request, env),
    async close() {
      await Promise.allSettled(pending.values());
      await Promise.all([...hosts.values()].map(host => host.stop()));
    }
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const gateway = localGateway();
  const server = createServer(async (req, res) => {
    try {
      const response = await gateway.fetch(new Request("http://127.0.0.1" + req.url, { method: req.method }));
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch { res.writeHead(503); res.end(); }
  });
  const refresh = () => {
    for (const land of ["valhodl", "dsb"]) gateway.refresh(land).catch(error => console.error(land, error.message));
  };
  refresh();
  const timer = setInterval(refresh, 2000);
  server.listen(8214, "127.0.0.1", () => console.log("Local native releases on http://127.0.0.1:8214/api/native-lands/"));
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, async () => {
    clearInterval(timer);
    server.close();
    await gateway.close();
  });
}
