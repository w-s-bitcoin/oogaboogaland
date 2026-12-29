// Build the standalone demo, portable player SDK and optional offline ₿IFRÖST host.
import { writeSDK } from "../player-sdk/build.mjs";
import { equipmentMarkup, aimMarkup, aimStyles } from "../player-sdk/assemble.mjs";
import { installLands, readLand } from "../player-sdk/release.mjs";
import { loadThree } from "../player-sdk/runtime.mjs";
import { defaultThree } from "../player-sdk/versions.mjs";
import { buildDirectory } from "./directory.mjs";
import { MANIFEST_BYTES, parseManifest } from "../../worker/src/ooga-manifest.js";
import { OUTFITS_PATH, OUTFITS_BYTES, parseOutfits } from "../../worker/src/repository-outfits.js";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url)), root = resolve(here, "../..");
const out = resolve(root, "untracked/breakwater");
mkdirSync(out, { recursive: true });
const accounts=process.argv.includes("--accounts"), travel=process.argv.includes("--travel");
const custom=process.argv.slice(2).find(p=>!p.startsWith("--"));
if (accounts && (custom || travel || process.argv.some(p=>p.startsWith("--profile="))))
  throw new Error("--accounts uses the OBL session. Omit local character, profile and --travel options.");
const path = custom || resolve(root, "src/characters-baked/w-s-bitcoin.json");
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

const {member,script:three}=loadThree(out);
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
// Keep the local travel authority and its catalog separate from static previews.
const target=accounts ? resolve(out,"accounts") : travel ? resolve(out,"travel") : out, play=resolve(target,"play");
mkdirSync(play, { recursive: true });
const extra=process.argv.slice(2).filter(p=>p.startsWith("--land="));
if (accounts || travel || process.argv.includes("--bifrost") || extra.length) {
  // A visit starts empty. Only the host knows which character is coming.
  const body=template.slice(template.indexOf("<body>")+6,template.indexOf("<script>/* SCRIPT */"))
    .replace("<!-- COAST -->","").replace("PLAYER_DATA","").replace("GUEST_DATA","").replace("LOOKS_DATA","e30=");
  const contained=read("style.css").replace(/@media\s*(?:\(pointer:\s*coarse\),\s*)?/g,"@container ").replaceAll("vw","cqw");
  const demo={manifest:JSON.parse(read("land.json")),body,style:contained,script:game,assets};
  const runtimes=new Map([[defaultThree,runtime]]);
  const releases=installLands(play,[demo,...extra.map(p=>readLand(p.slice(7)))],version=>{
    if (!runtimes.has(version)) runtimes.set(version,loadThree(out,version).script+"\n;\n"+sdk);
    return runtimes.get(version);
  });
  // The fork's default branch does not contain the example.
  releases[0].sourcePath="/tree/codex/three-land/experiments/breakwater";
  buildDirectory(target,accounts ? null : player,looks,releases,travel || accounts);
  if (accounts) {
    // A candidate server allowlist, kept outside the served tree. Releases
    // require review before an operator installs this as a Worker binding.
    const bundled=Object.create(null);
    const dir=resolve(root,"src/characters-baked");
    for (const file of readdirSync(dir)) {
      if (!file.endsWith(".json") || file==="sources.json") continue;
      const body=JSON.parse(readFileSync(resolve(dir,file),"utf8"));
      if (baked.validate(body)) throw new Error("Invalid island bake: "+file);
      bundled[body.character.handle]=hash(JSON.stringify(body),"sha256","hex");
    }
    const catalog={releases:releases.map(({id,slug,file,repository})=>({id,slug,file,repository})),bundled};
    writeFileSync(resolve(target,"catalog.json"),JSON.stringify(catalog,null,2)+"\n");
    // Apply to every game file, even on a direct visit or after a catalog change.
    writeFileSync(resolve(play,"_headers"),"/land-*.html\n"+
      "  Content-Security-Policy: sandbox allow-scripts allow-pointer-lock; frame-ancestors 'self'; connect-src 'none'; form-action 'none'\n"+
      "  Referrer-Policy: no-referrer\n  X-Content-Type-Options: nosniff\n");
  }
  console.log("Installed",releases.map(row=>row.name).join(", "));
  if (travel) {
    const {serveTravel}=await import("./travel-server.mjs");
    serveTravel(play,releases,JSON.parse(player));
  }
} else writeFileSync(resolve(play,"index.html"),html);
if (!accounts) {
  writeFileSync(resolve(play,"breakwater.html"),html);
  console.log("Player SHA-256", hash(player, "sha256", "hex"));
}
console.log(resolve(play,"index.html"));
