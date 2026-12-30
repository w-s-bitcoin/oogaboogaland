// Package the SDK and reviewed local land releases for the unofficial chamber.
import { writeAdapters } from "../player-sdk/build.mjs";
import { installLands, readLand } from "../player-sdk/release.mjs";
import { localSites } from "../player-sdk/land-server.mjs";
import { loadThree } from "../player-sdk/runtime.mjs";
import { defaultThree, primaryCombat } from "../player-sdk/versions.mjs";
import { baked, approveRooms, approveShells, writeHost, servePreview } from "./host-output.mjs";
import { roomScope } from "../../worker/src/land-identity.js";
import { reviewedLand } from "./review.mjs";
import { MANIFEST_BYTES, parseManifest } from "../../worker/src/ooga-manifest.js";
import { OUTFITS_PATH, OUTFITS_BYTES, parseOutfits } from "../../worker/src/repository-outfits.js";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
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
const streams=process.argv.slice(2).filter(p=>p.startsWith("--stream=")).map(p=>p.slice(9));
const liveTest=process.argv.includes("--live-test");
if (liveTest && (!travel || accounts || !streams.length)) throw Error("Use --live-test only with local --travel and --stream=<land-id>");
if (streams.some(id=>!shells.includes(id))) throw Error("Approve --shell=<land-id> before enabling Go Live");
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

const adapters=writeAdapters(out);
writeFileSync(resolve(out,"ooga-three-1.js"),adapters.get(primaryCombat));
const runtimes=new Map([[defaultThree,loadThree(out).script]]);
// Keep the local travel authority and its catalog separate from static previews.
const approved=process.argv.slice(2).filter(arg=>arg.startsWith("--reviewed="));
if (approved.length && !sites) throw new Error("Reviewed releases require --travel or --accounts");
const base=approved.length ? resolve(out,"reviewed") : out;
const target=sites ? resolve(base,"isolated",accounts ? "accounts" : liveTest ? "live-test" : shells.length ? (voiceTest ? "shell-test" : "shell") : external.length ? "verified" : rooms.length ? "rooms" : "travel") : base;
const play=resolve(target,"play"), games=sites ? resolve(target,"games") : play;
mkdirSync(play, { recursive: true });
mkdirSync(games, { recursive: true });
const extra=process.argv.slice(2).filter(p=>p.startsWith("--land="));
if (accounts || travel || process.argv.includes("--bifrost") || extra.length) {
  if (!extra.length && !approved.length) throw new Error("Supply --land=path/to/ooga/connected or --reviewed=<review ID>");
  const packages=[...extra.map(p=>readLand(p.slice(7))),...approved.map(p=>reviewedLand(p.slice(11),{accounts}))];
  const releases=installLands(games,packages,(version,combat)=>{
    if (!runtimes.has(version)) runtimes.set(version,loadThree(out,version).script);
    return runtimes.get(version)+"\n;\n"+adapters.get(combat);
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
  approveRooms(releases,rooms,voice,duels);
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
  approveShells(releases,shells,sites,streams);
  writeHost(target,{sites,releases,player,looks,travel,accounts,voiceTest,liveTest});
  console.log("Installed",releases.map(row=>row.name).join(", "));
  if (travel) await servePreview(target,{sites,releases,player});
  console.log(resolve(play,"index.html"));
} else {
  // A standalone fitting room is a separate, explicitly local build input.
  writeFileSync(resolve(out,"offline-visitor.json"),JSON.stringify({player:player.toString("base64"),looks}));
  console.log("Prepared the SDK and local fixtures in",out);
}
