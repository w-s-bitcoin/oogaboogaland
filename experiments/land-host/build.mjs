// Package the SDK and reviewed local land releases for the unofficial chamber.
import { writeSDK } from "../player-sdk/build.mjs";
import { installLands, readLand } from "../player-sdk/release.mjs";
import { localSites, serveLands } from "../player-sdk/land-server.mjs";
import { loadThree } from "../player-sdk/runtime.mjs";
import { defaultThree } from "../player-sdk/versions.mjs";
import { buildDirectory } from "./directory.mjs";
import { roomScope } from "../../worker/src/land-identity.js";
import { reviewedLand } from "./review.mjs";
import { MANIFEST_BYTES, parseManifest } from "../../worker/src/ooga-manifest.js";
import { OUTFITS_PATH, OUTFITS_BYTES, parseOutfits } from "../../worker/src/repository-outfits.js";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url)), root = resolve(here, "../..");
const out = resolve(root, "untracked/breakwater");
mkdirSync(out, { recursive: true });
const accounts=process.argv.includes("--accounts"), travel=process.argv.includes("--travel");
const rooms=process.argv.slice(2).filter(p=>p.startsWith("--rooms=")).map(p=>p.slice(8));
const external=process.argv.slice(2).filter(p=>p.startsWith("--self-host=")).map(p=>p.slice(12));
if (external.length && !rooms.length) throw new Error("Approve --rooms=<land-id> before self-hosting");
const duels=process.argv.slice(2).filter(p=>p.startsWith("--duels=")).map(p=>p.slice(8));
const voice=process.argv.slice(2).filter(p=>p.startsWith("--voice=")).map(p=>p.slice(8));
const shells=process.argv.slice(2).filter(p=>p.startsWith("--shell=")).map(p=>p.slice(8));
if (shells.length && !travel && !accounts) throw Error("The OBL shell needs an isolated visit");
const voiceTest=process.argv.includes("--voice-test");
if (voice.some(id=>!rooms.includes(id))) throw new Error("Approve --rooms=<land-id> before enabling voice");
if (voiceTest && (!travel || accounts || !voice.length)) throw new Error("Test tones require local --travel and --voice=<land-id>");
if (duels.some(id=>!rooms.includes(id))) throw new Error("Approve --rooms=<land-id> before enabling duels");
if (rooms.length && !accounts && !travel) throw new Error("Use --rooms=<land-id> with --travel or --accounts");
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

const baked = BL.characterBaked;
if (statSync(path).size > baked.LIMITS.bytes) throw new Error("Character exceeds 2 MiB");
const player = readFileSync(path);
const reason = baked.validate(JSON.parse(player));
if (reason) throw new Error(reason);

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

const sdk=writeSDK(out);
writeFileSync(resolve(out,"ooga-three-1.js"),sdk);
const runtime=loadThree(out).script+"\n;\n"+sdk;
// Keep the local travel authority and its catalog separate from static previews.
const approved=process.argv.slice(2).filter(arg=>arg.startsWith("--reviewed="));
if (approved.length && !sites) throw new Error("Reviewed releases require --travel or --accounts");
const base=approved.length ? resolve(out,"reviewed") : out;
const target=sites ? resolve(base,"isolated",accounts ? "accounts" : shells.length ? (voiceTest ? "shell-test" : "shell") : external.length ? "verified" : rooms.length ? "rooms" : "travel") : base;
const play=resolve(target,"play"), games=sites ? resolve(target,"games") : play;
mkdirSync(play, { recursive: true });
mkdirSync(games, { recursive: true });
const extra=process.argv.slice(2).filter(p=>p.startsWith("--land="));
if (accounts || travel || process.argv.includes("--bifrost") || extra.length) {
  if (!extra.length && !approved.length) throw new Error("Supply --land=path/to/ooga/connected or --reviewed=<review ID>");
  const packages=[...extra.map(p=>readLand(p.slice(7))),...approved.map(p=>reviewedLand(p.slice(11),{accounts}))];
  const runtimes=new Map([[defaultThree,runtime]]);
  const releases=installLands(games,packages,version=>{
    if (!runtimes.has(version)) runtimes.set(version,loadThree(out,version).script+"\n;\n"+sdk);
    return runtimes.get(version);
  },sites);
  for (const [i,{review}] of packages.entries()) {
    if (!review) continue;
    releases[i].commit=review.commit;
    releases[i].sourcePath="/tree/"+review.commit;
    releases[i].reviewId=review.id;
  }
  // Record operator-reviewed source revisions. Local builds can remain unpinned.
  for (const arg of process.argv.slice(2).filter(s=>s.startsWith("--source="))) {
    const match=/^--source=([a-z0-9-]+)@([a-f0-9]{40})$/.exec(arg);
    const row=match && releases.find(r=>r.id===match[1]);
    if (!row || row.commit) throw new Error("Expected --source=<installed-id>@<full commit SHA>");
    row.commit=match[2];
    row.sourcePath="/tree/"+row.commit;
  }
  // A package requests multiplayer. The operator must also select the release.
  for (const id of rooms) {
    const release=releases.find(r=>r.id===id);
    if (!release?.multiplayer) throw new Error("Missing multiplayer declaration for "+id);
    release.rooms=true;
    if (voice.includes(id)) {
      if (!release.proximityVoice) throw new Error("Missing proximityVoice declaration for "+id);
      release.voice=true;
    }
    if (duels.includes(id)) {
      if (!release.duelArena) throw new Error("Missing reviewed duel arena for "+id);
      release.duels=release.duelArena;
    }
  }
  // Only the operator supplies network destinations. Validate before writing
  // either the browser policy or the private account catalog.
  for (const spec of external) {
    const [id,endpoint,...rest]=spec.split("@");
    const release=releases.find(row=>row.id===id);
    if (!release?.rooms || release.roomURL || rest.length || (travel ? endpoint!==undefined : !endpoint))
      throw new Error("Use --self-host=<id> locally or --self-host=<id>@wss://host/room/<id> with --accounts");
    release.roomURL=travel ? "ws://127.0.0.1:"+(port+2)+"/room/"+id : endpoint;
    roomScope(sites.chamber,release);
  }
  if (travel && external.length && rooms.some(id=>!releases.find(r=>r.id===id).roomURL))
    throw new Error("Use separate local previews for verified and chamber-hosted rooms");
  // A builder cannot opt into the persistent OBL page or its voice policy.
  for (const id of shells) {
    const release=releases.find(row=>row.id===id);
    if (!release?.origin || release.origin===sites.chamber || release.roomURL)
      throw Error("The shell pilot requires an isolated land with OBL-hosted rooms");
    release.shell=true;
  }
  buildDirectory(target,accounts ? null : player,looks,releases,travel || accounts,voiceTest,sites?.chamber);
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
    const catalog={chamber:sites.chamber,releases:releases.map(({id,slug,file,repository,origin,commit,reviewId,rooms,duels,voice,roomURL})=>({id,slug,file,repository,origin,commit,reviewId,rooms,duels,voice,roomURL})),bundled};
    writeFileSync(resolve(target,"catalog.json"),JSON.stringify(catalog,null,2)+"\n");
    writeFileSync(resolve(play,"_headers"),"/*\n  Content-Security-Policy: frame-ancestors 'none'\n  Referrer-Policy: no-referrer\n");
  }
  console.log("Installed",releases.map(row=>row.name).join(", "));
  if (travel) {
    const {serveTravel}=await import("./travel-server.mjs");
    const server=serveLands(games,hosting);
    if (rooms.length) {
      const second={character:{handle:"Tidewalker",generated:true,joined:1,lastCommit:1}};
      if (JSON.parse(player).character.handle.toLowerCase()===second.character.handle.toLowerCase()) throw new Error("Use distinct players");
      buildDirectory(target,Buffer.from(JSON.stringify(second)),{second:true,
        pets:{format:1,active:"bearded-dragon",sizes:{"bearded-dragon":85}}},releases,true,voiceTest,sites.chamber);
      const preview={origin:sites.chamber,releases,players:[JSON.parse(player),second]};
      if (external.length) {
        const {serveVerifiedPreview}=await import("./verified-preview.mjs");
        await serveVerifiedPreview(play,preview,server);
      } else {
        const local=spawn("deno",["run","--no-prompt","--no-config","--allow-net=127.0.0.1:"+port,
          "--allow-read="+play,resolve(here,"room-preview.mjs"),play],{stdio:["pipe","inherit","inherit"]});
        local.stdin.end(JSON.stringify(preview));
        local.on("error",()=>{ console.error("Local rooms need Deno 2 on PATH"); process.exitCode=1; server.close(); });
        local.on("exit",code=>{ process.exitCode=code || 0; server.close(); });
      }
    } else serveTravel(play,releases,JSON.parse(player),sites.chamber).once("close",()=>server.close());
  }
  console.log(resolve(play,"index.html"));
} else {
  // A standalone fitting room is a separate, explicitly local build input.
  writeFileSync(resolve(out,"offline-visitor.json"),JSON.stringify({player:player.toString("base64"),looks}));
  console.log("Prepared the SDK and local fixtures in",out);
}
