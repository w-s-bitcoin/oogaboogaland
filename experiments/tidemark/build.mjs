// Local only. Make one portable page with a pinned copy of Three, two data files and no runtime requests.
import { assemble, equipmentMarkup, aimMarkup, aimStyles } from "../player-sdk/assemble.mjs";
import { buildDirectory } from "./directory.mjs";
import { MANIFEST_BYTES, parseManifest } from "../../worker/src/ooga-manifest.js";
import { OUTFITS_PATH, OUTFITS_BYTES, parseOutfits } from "../../worker/src/repository-outfits.js";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url)), root = resolve(here, "../..");
const out = resolve(root, "untracked/tidemark");
mkdirSync(out, { recursive: true });
// A lightweight rebuild must never remove L from a previously installed two-land preview.
const coast = process.argv.includes("--coast") || existsSync(resolve(out,"play/breakwater.html"));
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
const sdk = assemble(guest)+"\n"+read("../player-sdk/crossing.js");
writeFileSync(resolve(out, "ooga-three-1.mjs"), sdk + "\nexport { createOogaSDK, watchOoga, oogaView, adoptOogaView };\n");
const contents = [three, sdk, read("ooga-three.js"), read("island.js"), read("looks.js"), read("game.js")];
const assets = [];
if (coast) {
  // The experimental high-detail edition is opt-in. Nothing is fetched while playing.
  const directory = resolve(out, "assets");
  mkdirSync(directory, { recursive: true });
  for (const [file, asset] of Object.entries(JSON.parse(read("coast-assets.json")))) {
    const dest = resolve(directory, file);
    if (!existsSync(dest)) {
      if (new URL(asset.url).origin !== "https://dl.polyhaven.org") throw new Error(asset.url);
      execFileSync("curl", ["-fsS", "--retry", "2", "--max-time", "120", "-A",
        "Tidemark-OBL-local-prototype/1.0 (https://github.com/w-s-bitcoin/oogaboogaland)", asset.url, "-o", dest]);
    }
    const bytes = readFileSync(dest);
    if (hash(bytes, "sha256", "hex") !== asset.sha256) throw new Error("Asset checksum mismatch for " + file);
    assets.push('<script type="application/octet-stream" id="' + file + '">' + bytes.toString("base64") + '</script>');
  }
  const loader = member("examples/jsm/loaders/HDRLoader.js")
    .replace("import {", "const {").replace("} from 'three';", "} = THREE;").replace("export { HDRLoader };", "return HDRLoader;");
  const water = member("examples/jsm/objects/Water.js")
    .replace("import {", "const {").replace("} from 'three';", "} = THREE;").replace("export { Water };", "return Water;");
  contents.splice(-1, 0, "const HDRLoader = (() => {" + loader + "})();",
    "const Water = (() => {" + water + "})();", read("breakwater.js"));
}
const style = read("style.css")+"\n"+aimStyles(), script = contents.join("\n;\n").replace(/<\/script/gi, "<\\/script");
const page = read("index.html")
  .replace("<!-- AIM -->", aimMarkup)
  .replace("<!-- EQUIPMENT -->", equipmentMarkup)
  .replace("<!-- COAST -->", () => assets.join("\n"))
  .replace("STYLE_HASH", hash(style)).replace("SCRIPT_HASH", hash(script))
  .replace("/* STYLE */", () => style).replace("/* SCRIPT */", () => script);
const html=page.replace("PLAYER_DATA",player.toString("base64"))
  .replace("LOOKS_DATA",Buffer.from(JSON.stringify(looks)).toString("base64"))
  .replace("GUEST_DATA",Buffer.from(JSON.stringify(data)).toString("base64"));
mkdirSync(resolve(out, "play"), { recursive: true });
const output = resolve(out, "play/index.html");
writeFileSync(output, html);
if (coast) writeFileSync(resolve(out,"play/breakwater.html"), html);
console.log("Player SHA-256", hash(player, "sha256", "hex"));
console.log(output);

if (process.argv.includes("--bifrost")) {
  if (!coast) throw new Error("Include --coast for the two-land directory");
  // Connected visits start empty. The frame has no local wardrobe book or second visitor.
  // Size the embedded HUD against its visible host rectangle even if a sandbox
  // reports device pixels as its viewport. Standalone pages keep their media rules.
  const contained = "body{contain:layout size;container-type:size;width:100vw;height:100vh}\n"+
    read("style.css").replace(/@media\s*(?:\(pointer:\s*coarse\),\s*)?/g,"@container ")
      .replaceAll("vw","cqw")+"\n"+aimStyles();
  const visitor=page.replace(hash(style),hash(contained)).replace(style,()=>contained);
  writeFileSync(resolve(out,"play/visitor.html"),visitor.replace("PLAYER_DATA","")
    .replace("GUEST_DATA","").replace("LOOKS_DATA","e30="));
  buildDirectory(out,player,looks);
}
