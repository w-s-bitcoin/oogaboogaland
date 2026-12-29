// Package the SDK and reviewed local land releases for the unofficial chamber.
import { writeSDK } from "../player-sdk/build.mjs";
import { installLands, readLand } from "../player-sdk/release.mjs";
import { localSites, serveLands } from "../player-sdk/land-server.mjs";
import { loadThree } from "../player-sdk/runtime.mjs";
import { defaultThree } from "../player-sdk/versions.mjs";
import { buildDirectory } from "./directory.mjs";
import { MANIFEST_BYTES, parseManifest } from "../../worker/src/ooga-manifest.js";
import { OUTFITS_PATH, OUTFITS_BYTES, parseOutfits } from "../../worker/src/repository-outfits.js";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url)), root = resolve(here, "../..");
const out = resolve(root, "untracked/breakwater");
mkdirSync(out, { recursive: true });
const accounts=process.argv.includes("--accounts"), travel=process.argv.includes("--travel");
const port=Number(process.argv.find(p=>p.startsWith("--port="))?.slice(7) ?? (accounts ? 8164 : 8160));
const sites=accounts && (process.env.OBL_CHAMBER_ORIGIN || process.env.OBL_LANDS_ORIGIN)
  ? {chamber:process.env.OBL_CHAMBER_ORIGIN,lands:process.env.OBL_LANDS_ORIGIN}
  : accounts || travel ? localSites(port) : null;
const custom=process.argv.slice(2).find(p=>!p.startsWith("--"));
if (accounts && (custom || travel || process.argv.some(p=>p.startsWith("--profile="))))
  throw new Error("--accounts uses the OBL session. Omit local character, profile and --travel options.");
const path = custom || resolve(root, "src/characters-baked/w-s-bitcoin.json");
const hash = (data, algorithm = "sha256", encoding = "base64") => createHash(algorithm).update(data).digest(encoding);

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

const sdk=writeSDK(out,guest);
writeFileSync(resolve(out,"ooga-three-1.js"),sdk);
const runtime=loadThree(out).script+"\n;\n"+sdk;
// Keep the local travel authority and its catalog separate from static previews.
const target=sites ? resolve(out,"isolated",accounts ? "accounts" : "travel") : out;
const play=resolve(target,"play"), games=sites ? resolve(target,"games") : play;
mkdirSync(play, { recursive: true });
mkdirSync(games, { recursive: true });
const extra=process.argv.slice(2).filter(p=>p.startsWith("--land="));
if (accounts || travel || process.argv.includes("--bifrost") || extra.length) {
  if (!extra.length) throw new Error("Supply --land=path/to/ooga/connected for each reviewed land");
  const runtimes=new Map([[defaultThree,runtime]]);
  const releases=installLands(games,extra.map(p=>readLand(p.slice(7))),version=>{
    if (!runtimes.has(version)) runtimes.set(version,loadThree(out,version).script+"\n;\n"+sdk);
    return runtimes.get(version);
  },sites);
  // Record operator-reviewed source revisions. Local builds can remain unpinned.
  for (const arg of process.argv.slice(2).filter(s=>s.startsWith("--source="))) {
    const match=/^--source=([a-z0-9-]+)@([a-f0-9]{40})$/.exec(arg);
    const row=match && releases.find(r=>r.id===match[1]);
    if (!row || row.commit) throw new Error("Expected --source=<installed-id>@<full commit SHA>");
    row.commit=match[2];
    row.sourcePath="/tree/"+row.commit;
  }
  buildDirectory(target,accounts ? null : player,looks,releases,travel || accounts);
  const hosting={sites,releases:releases.map(({id,file,origin})=>({id,file,origin}))};
  if (sites) writeFileSync(resolve(games,"releases.json"),JSON.stringify(hosting,null,2)+"\n");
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
    const catalog={chamber:sites.chamber,releases:releases.map(({id,slug,file,repository,origin,commit})=>({id,slug,file,repository,origin,commit})),bundled};
    writeFileSync(resolve(target,"catalog.json"),JSON.stringify(catalog,null,2)+"\n");
    writeFileSync(resolve(play,"_headers"),"/*\n  Content-Security-Policy: frame-ancestors 'none'\n  Referrer-Policy: no-referrer\n");
  }
  console.log("Installed",releases.map(row=>row.name).join(", "));
  if (travel) {
    const {serveTravel}=await import("./travel-server.mjs");
    const server=serveLands(games,hosting);
    serveTravel(play,releases,JSON.parse(player),sites.chamber).once("close",()=>server.close());
  }
  console.log(resolve(play,"index.html"));
} else {
  // A standalone fitting room is a separate, explicitly local build input.
  writeFileSync(resolve(out,"offline-visitor.json"),JSON.stringify({player:player.toString("base64"),looks}));
  console.log("Prepared the SDK and offline guest in",out);
}
