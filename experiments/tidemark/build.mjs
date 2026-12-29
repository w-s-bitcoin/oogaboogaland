// Local only. Make one portable page with a pinned copy of Three, two data files and no runtime requests.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url)), root = resolve(here, "../..");
const out = resolve(root, "untracked/tidemark");
mkdirSync(out, { recursive: true });
const path = process.argv[2] || resolve(root, "src/characters-baked/w-s-bitcoin.json");
const hash = (data, algorithm = "sha256", encoding = "base64") => createHash(algorithm).update(data).digest(encoding);
const read = file => readFileSync(resolve(here, file), "utf8");

globalThis.window = globalThis;
for (const mod of ["math", "scene", "models", "hero-body", "contributor-identities", "characters", "character-baked"]) await import("../../src/js/" + mod + ".js");
const guest = {handle: "Tidewalker", joined: 1, lastCommit: 1, look: { build: "slim", hair: "#20375c", skin: "#dc8e5e", fur: "#119591", height: 1.15 }};
BL.characters.add(guest);
const rig = BL.models.caveman(BL.characters.traitsFor(guest.handle));
const data = BL.characterBaked.bake(rig.template, null, guest, {});

const baked = BL.characterBaked;
if (statSync(path).size > baked.LIMITS.bytes) throw new Error("Character exceeds 2 MiB");
const player = readFileSync(path);
for (const character of [data, JSON.parse(player)]) {
  const reason = baked.validate(character);
  if (reason) throw new Error(reason);
}

// Extract only the two verified members. No npm install or third-party lifecycle scripts.
const version = "0.180.0", archive = resolve(out, "three-" + version + ".tgz");
if (!existsSync(archive)) execFileSync("npm", ["pack", "three@" + version, "--ignore-scripts", "--silent"], { cwd: out });
const pkg = readFileSync(archive);
if (hash(pkg, "sha512") !== "o+qycAMZrh+TsE01GqWUxUIKR1AL0S8pq7zDkYOQw8GqfX8b8VoCKYUoHbhiX5j+7hr8XsuHDVU6+gkQJQKg9w==") {
  throw new Error("Unexpected Three.js archive");
}
const member = name => execFileSync("tar", ["-xzOf", "-", "package/" + name], {
  input: pkg, encoding: "utf8", maxBuffer: 5 * 1024 * 1024
});
writeFileSync(resolve(out, "three.cjs"), member("build/three.cjs"));
const three = "/* " + member("LICENSE") + " */\nconst THREE = (() => { const exports = {};\n" +
  member("build/three.cjs") + "\nreturn exports; })();";
// The same isolated adapter can be used by a different Three.js host.
const shared = ["math", "scene", "models", "character-baked", "python-pet"]
  .map(file => read("../../src/js/" + file + ".js")).join("\n;\n");
const sdk = `function createOogaSDK(THREE) {
  "use strict";
  const window = { BL: {} }, BL = window.BL;
  ${shared}
  ${read("ooga-three.js")}
  return OogaThree;
}`;
writeFileSync(resolve(out, "ooga-three-1.mjs"), sdk + "\nexport { createOogaSDK };\n");
const contents = [three, sdk, "const OogaThree = createOogaSDK(THREE);", read("island.js"), read("game.js")];
const style = read("style.css"), script = contents.join("\n;\n").replace(/<\/script/gi, "<\\/script");
const html = read("index.html")
  .replace("STYLE_HASH", hash(style)).replace("SCRIPT_HASH", hash(script))
  .replace("PLAYER_DATA", player.toString("base64"))
  .replace("GUEST_DATA", Buffer.from(JSON.stringify(data)).toString("base64"))
  .replace("/* STYLE */", () => style).replace("/* SCRIPT */", () => script);
mkdirSync(resolve(out, "play"), { recursive: true });
const output = resolve(out, "play/index.html");
writeFileSync(output, html);
console.log("Player SHA-256", hash(player, "sha256", "hex"));
console.log(output);
