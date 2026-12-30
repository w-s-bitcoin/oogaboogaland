// Copied into each owner's source repository. No installation or credentials needed.
import { lstatSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

export const asset = "obl-native.json.gz";
export function packageSource(root, commit) {
  if (!/^[a-f0-9]{40}$/.test(commit)) throw Error("Pass the full tagged commit");
  const { land, paths } = JSON.parse(readFileSync(join(root, "native.json"), "utf8"));
  const files = {};
  for (const path of paths) {
    if (!/^(src|worker\/src)\/([a-z0-9-]+\/)*[a-z0-9.-]+\.(js|css)$/.test(path)) throw Error("Invalid source path");
    const file = join(realpathSync(root), path);
    if (!lstatSync(file).isFile() || realpathSync(file) !== file) throw Error("Expected regular source file " + path);
    files[path] = readFileSync(file, "utf8");
  }
  return gzipSync(JSON.stringify({ api: 1, land, commit, files }), { level: 9 });
}

const here = fileURLToPath(import.meta.url);
if (process.argv[1] && resolve(process.argv[1]) === here) {
  writeFileSync(asset, packageSource(dirname(here), process.argv[2]));
}
