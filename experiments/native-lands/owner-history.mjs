// Export only the paths in this land's release contract, from the current
// branch into a fresh, unconnected local repo. Never change the source index.
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, readFileSync, realpathSync } from "node:fs";
import { resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { root, seed, spec, write } from "./source.mjs";

export async function ownerHistory(land, dir) {
  const { paths } = spec(land);
  const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  if (git(root, "rev-parse", "--show-toplevel") !== realpathSync(root) ||
      git(root, "rev-parse", "--is-shallow-repository") !== "false")
    throw Error("Use the complete OBL checkout at its root");
  const branch = git(root, "symbolic-ref", "HEAD");
  const source = git(root, "rev-parse", branch);
  if (git(root, "status", "--porcelain", "--", ...paths)) throw Error("Commit the land files before exporting");
  mkdirSync(dir, { mode: 0o700 });
  const repo = seed(land, resolve(dir, land));
  git(repo, "init", "--quiet", "--initial-branch=rock");
  const out = spawn("git", ["fast-export", "--use-done-feature", "--signed-commits=strip",
    "--refspec=" + branch + ":refs/heads/rock", branch, "--", ...paths],
    { cwd: root, stdio: ["ignore", "pipe", "inherit"] });
  const input = spawn("git", ["fast-import", "--quiet"], { cwd: repo, stdio: ["pipe", "ignore", "inherit"] });
  const [[a], [b]] = await Promise.all([once(out, "close"), once(input, "close"), pipeline(out.stdout, input.stdin)]);
  if (a !== 0 || b !== 0 || git(root, "rev-parse", branch) !== source)
    throw Error("Incomplete export or changed source branch");
  git(repo, "read-tree", "HEAD");
  const tracked = git(repo, "ls-files").split("\n");
  if (tracked.length !== paths.length || tracked.some(path => !paths.includes(path)) || git(repo, "remote"))
    throw Error("Unexpected owner repository contents");
  for (const path of paths) {
    const bytes = execFileSync("git", ["show", "HEAD:" + path], { cwd: repo, maxBuffer: 32 * 1024 * 1024 });
    if (!bytes.equals(readFileSync(resolve(repo, path)))) throw Error("History differs from the exported file " + path);
  }
  const receipt = { land, source, tip: git(repo, "rev-parse", "HEAD"),
    commits: Number(git(repo, "rev-list", "--count", "HEAD")), paths };
  write(dir, "export.json", receipt);
  return receipt;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [land, dest] = process.argv.slice(2);
  if (!dest) throw Error("Choose a land and a new private export directory");
  console.log(await ownerHistory(land, resolve(dest)));
}
