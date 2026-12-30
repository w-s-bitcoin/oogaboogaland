// A separate offline installation. Local Wrangler state belongs to this preview,
// never to the staging or production binding configurations.
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { existsSync, mkdtempSync, mkdirSync } from "node:fs";
import { bindings, build } from "./build.mjs";
import { output, root, write } from "./source.mjs";

export function local(dir) {
  const assets = [], games = [], vars = {}, configs = {};
  for (const land of ["valhodl", "dsb"]) {
    const binding = bindings(land, "local");
    assets.push(binding.assets);
    games.push(binding.games);
    Object.assign(vars, binding.cutover);
    configs[land] = build(land, "local", null, null, dir);
  }
  const classes = ["Room", "GameHost", "Inspector", "Audience", "WorldWatch", "ChatDirectory", "SiteRoster"];
  const names = ["ROOM", "GAMES", "INSPECTOR", "AUDIENCE", "WORLD", "CHATS", "ROSTER"];
  const site = join(dir, "site");
  mkdirSync(site, { recursive: true });
  write(dir, "wrangler.json", {
    name: "oogaboogaland-local", main: relative(dir, join(root, "experiments/native-lands/core.js")),
    compatibility_date: "2026-10-02", workers_dev: false, preview_urls: false,
    assets: { directory: "./site", binding: "ASSETS", html_handling: "drop-trailing-slash",
      run_worker_first: ["/auth/*", "/api/*", "/game/*", "/room"] },
    vars: { ENVIRONMENT: "local", SITE_ORIGIN: "http://localhost:8787", DSB_RESCUE: "1", ...vars },
    services: assets,
    durable_objects: { bindings: classes.map((class_name, i) => ({ name: names[i], class_name })).concat(games) },
    migrations: [{ tag: "v1", new_sqlite_classes: classes }],
    d1_databases: [{ binding: "DB", database_name: "native-local", database_id: "00000000-0000-0000-0000-000000000000",
      migrations_dir: relative(dir, join(root, "worker/migrations")) }]
  });
  return { core: dir, ...configs };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  mkdirSync(output, { recursive: true });
  const dir = process.argv[2] ? resolve(process.argv[2]) : mkdtempSync(join(output, "preview-"));
  if (existsSync(join(dir, "wrangler.json"))) throw Error("Choose a fresh directory");
  console.log(JSON.stringify(local(dir), null, 2));
}
