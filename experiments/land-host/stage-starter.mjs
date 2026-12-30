// Freeze a tested starter archive for a versioned release. No network calls.
// Keep the npm project private. Builders install the exact checksum-pinned tarball.
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { digest } from "../player-sdk/package.mjs";
import { starterVersion } from "./starter.mjs";

const base = fileURLToPath(new URL("../../untracked/land-starter/", import.meta.url));
export function stageStarter(expected, parent = join(base, "releases")) {
  const file = "create-obl-land-" + starterVersion + ".tgz";
  const archive = join(base, "dist", file), data = readFileSync(archive);
  const sha256 = digest(data), checksum = sha256 + "  " + file + "\n";
  if (sha256 !== expected || readFileSync(archive + ".sha256", "utf8") !== checksum)
    throw Error("Expected the tested starter SHA-256");
  const dir = join(parent, "v" + starterVersion);
  mkdirSync(parent, { recursive: true });
  const tmp = mkdtempSync(join(parent, ".stage-"));
  try {
    writeFileSync(join(tmp, file), data, { flag: "wx" });
    writeFileSync(join(tmp, file + ".sha256"), checksum, { flag: "wx" });
    try { renameSync(tmp, dir); }
    catch (error) {
      if (!["ENOTEMPTY","EEXIST"].includes(error.code)) throw error;
      if (digest(readFileSync(join(dir, file))) !== expected || readFileSync(join(dir, file + ".sha256"), "utf8") !== checksum)
        throw Error("This starter version already exists with different content. Bump starterVersion.");
    }
    return dir;
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  console.log(stageStarter(process.argv[2]));
