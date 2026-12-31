// Copied to the owner repository. This test only needs Node and the export.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { Script } from "node:vm";
import { gunzipSync } from "node:zlib";
import { packageSource } from "./package.mjs";

test("contract: the native release contains the declared scene and game in source order", () => {
  const root = dirname(fileURLToPath(import.meta.url));
  const { land, paths } = JSON.parse(readFileSync(join(root, "native.json")));
  const commit = "a".repeat(40);
  const archive = JSON.parse(gunzipSync(packageSource(root, commit)));
  assert.equal(archive.commit, commit);
  assert.equal(archive.land, land);
  assert.deepEqual(Object.keys(archive.files), paths);
  assert.ok(["valhodl", "dsb"].includes(land));
  const keep = land === "valhodl";
  assert.ok(paths.includes("src/js/scene-" + (keep ? "keep" : "dsb") + ".js"));
  assert.ok(paths.includes("worker/src/games/" + (keep ? "keep" : "dsb-rescue") + ".js"));
  for (const [path, text] of Object.entries(archive.files)) {
    assert.equal(text, readFileSync(join(root, path), "utf8"));
    if (path.startsWith("worker/"))
      execFileSync(process.execPath, ["--check", "--input-type=module"], { input: text });
    else if (path.endsWith(".js")) new Script(text, { filename: path });
  }
});
