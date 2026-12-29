// Build the standalone demo, portable player SDK and optional offline ₿IFRÖST host.
import { writeSDK } from "../player-sdk/build.mjs";
import { equipmentMarkup, aimMarkup, aimStyles } from "../player-sdk/assemble.mjs";
import { installLands, readLand } from "../player-sdk/release.mjs";
import { buildDirectory } from "./directory.mjs";
import { MANIFEST_BYTES, parseManifest } from "../../worker/src/ooga-manifest.js";
import { OUTFITS_PATH, OUTFITS_BYTES, parseOutfits } from "../../worker/src/repository-outfits.js";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url)), root = resolve(here, "../..");
const out = resolve(root, "untracked/breakwater");
mkdirSync(out, { recursive: true });
const path = process.argv.slice(2).find(p => !p.startsWith("--")) || resolve(root, "src/characters-baked/w-s-bitcoin.json");
const hash = (data, algorithm = "sha256", encoding = "base64") => createHash(algorithm).update(data).digest(encoding);
const read = file => readFileSync(resolve(here, file), "utf8");

globalThis.window = globalThis;
for (const mod of ["math", "scene", "models", "hero-body", "contributor-identities", "characters", "character-baked", "character-movements"]) await import("../../src/js/" + mod + ".js");
const guest = {handle: "Tidewalker", joined: 1, lastCommit: 1, look: { pixieDust: true, build: "slim", hair: "#20375c", skin: "#dc8e5e", fur: "#119591", height: 1.15 }};
guest.source = hash(JSON.stringify(guest),"sha256","hex");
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

// Use only the public, manifest-selected files for this visitor. No account state or repository code.
const profile = process.argv.slice(2).find(p=>p.startsWith("--profile="))?.slice(10);
const looks = {};
if (profile) {
  const file = (path,limit) => {
    const target = resolve(profile,path);
    if (statSync(target).size > limit) throw new Error(path+" exceeds its size limit");
    return readFileSync(target,"utf8");
  };
  const manifest = parseManifest(file("ooga.json",MANIFEST_BYTES)), handle = JSON.parse(player).character.handle;
  if (!manifest.characters.includes(handle)) throw new Error("Profile does not list "+handle);
  if (manifest.wardrobe) looks.outfits = parseOutfits(file(OUTFITS_PATH,OUTFITS_BYTES));
  if (manifest.pets) {
    looks.pets = JSON.parse(file("pets/pets.json",512));
    BL.equipmentWardrobe.repositoryPet(looks.pets);
  }
  if (manifest.movements) {
    looks.movements = JSON.parse(file("movements/"+handle+".json",2048));
    if (!BL.characterMovements.valid(looks.movements)) throw new Error("Invalid personal movements");
  }
}
writeFileSync(resolve(out,"guest.json"),JSON.stringify(data));

// Extract selected files from the verified archive. No npm install or third-party lifecycle scripts.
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
const sdk = writeSDK(out,guest);
// Bundle the verified coast assets so playing Breakwater needs no network.
const assets = [], directory = resolve(out, "assets");
mkdirSync(directory, { recursive: true });
for (const [file, asset] of Object.entries(JSON.parse(read("coast-assets.json")))) {
  const dest = resolve(directory, file);
  if (!existsSync(dest)) {
    if (new URL(asset.url).origin !== "https://dl.polyhaven.org") throw new Error(asset.url);
    execFileSync("curl", ["-fsS", "--retry", "2", "--max-time", "120", "-A",
      "Breakwater-OBL-local-prototype/1.0 (https://github.com/w-s-bitcoin/oogaboogaland)", asset.url, "-o", dest]);
  }
  const bytes = readFileSync(dest);
  if (hash(bytes, "sha256", "hex") !== asset.sha256) throw new Error("Asset checksum mismatch for " + file);
  assets.push({name:file,bytes});
}
const loader = member("examples/jsm/loaders/HDRLoader.js")
  .replace("import {", "const {").replace("} from 'three';", "} = THREE;").replace("export { HDRLoader };", "return HDRLoader;");
const water = member("examples/jsm/objects/Water.js")
  .replace("import {", "const {").replace("} from 'three';", "} = THREE;").replace("export { Water };", "return Water;");
const contents = [read("ooga-three.js"), read("looks.js"),
  "const HDRLoader = (() => {" + loader + "})();", "const Water = (() => {" + water + "})();",
  read("breakwater.js"), read("game.js")];
const runtime = three+"\n;\n"+sdk, game = contents.join("\n;\n");
const style = read("style.css")+"\n"+aimStyles(), script = (runtime+"\n;\n"+game).replace(/<\/script/gi, "<\\/script");
const template = read("index.html");
const page = template
  .replace("<!-- AIM -->", aimMarkup)
  .replace("<!-- EQUIPMENT -->", equipmentMarkup)
  .replace("<!-- COAST -->", () => assets.map(({name,bytes}) =>
    '<script type="application/octet-stream" id="'+name+'">'+bytes.toString("base64")+'</script>').join("\n"))
  .replace("STYLE_HASH", hash(style)).replace("SCRIPT_HASH", hash(script))
  .replace("/* STYLE */", () => style).replace("/* SCRIPT */", () => script);
const html=page.replace("PLAYER_DATA",player.toString("base64"))
  .replace("LOOKS_DATA",Buffer.from(JSON.stringify(looks)).toString("base64"))
  .replace("GUEST_DATA",Buffer.from(JSON.stringify(data)).toString("base64"));
mkdirSync(resolve(out, "play"), { recursive: true });
const play=resolve(out,"play");
const extra=process.argv.slice(2).filter(p=>p.startsWith("--land="));
if (process.argv.includes("--bifrost") || extra.length) {
  // A visit starts empty. Only the host knows which character is coming.
  const body=template.slice(template.indexOf("<body>")+6,template.indexOf("<script>/* SCRIPT */"))
    .replace("<!-- COAST -->","").replace("PLAYER_DATA","").replace("GUEST_DATA","").replace("LOOKS_DATA","e30=");
  const contained="body{contain:layout size;container-type:size;width:100vw;height:100vh}\n"+
    read("style.css").replace(/@media\s*(?:\(pointer:\s*coarse\),\s*)?/g,"@container ").replaceAll("vw","cqw");
  const demo={manifest:JSON.parse(read("land.json")),body,style:contained,script:game,assets};
  const releases=installLands(play,[demo,...extra.map(p=>readLand(p.slice(7)))],runtime);
  // The fork's default branch does not contain the example.
  releases[0].sourcePath="/tree/codex/three-land/experiments/breakwater";
  buildDirectory(out,player,looks,releases);
  console.log("Installed",releases.map(row=>row.name).join(", "));
} else writeFileSync(resolve(play,"index.html"),html);
writeFileSync(resolve(play,"breakwater.html"),html);
console.log("Player SHA-256", hash(player, "sha256", "hex"));
console.log(resolve(play,"index.html"));
