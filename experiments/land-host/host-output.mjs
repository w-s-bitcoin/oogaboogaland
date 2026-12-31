// Both one-off builds and versioned releases use the same host policy and output.
import { serveLands } from "../player-sdk/land-server.mjs";
import { buildDirectory } from "./directory.mjs";
import { landMaxSeats } from "../../worker/src/land-wire.js";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url)), root = resolve(here, "../..");
globalThis.window = globalThis;
for (const mod of ["math", "scene", "models", "hero-body", "contributor-identities", "characters", "character-baked", "character-movements"]) await import("../../src/js/" + mod + ".js");

export const baked = BL.characterBaked;

export function approveRooms(releases,rooms,voice,duels) {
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
}

export function approveShells(releases,shells,sites,streams=[]) {
  // A builder cannot opt into the persistent OBL page or its voice policy.
  for (const id of shells) {
    const release=releases.find(row=>row.id===id);
    if (!release?.origin || release.origin===sites.chamber || release.roomURL)
      throw Error("The shell pilot requires an isolated land with OBL-hosted rooms");
    release.shell=true;
  }
  for (const id of streams) {
    const r=releases.find(row=>row.id===id);
    if (!r?.gameplayBroadcast || !r.rooms || !shells.includes(id) || r.roomURL)
      throw Error("Go Live requires gameplayBroadcast, an approved shell and OBL-hosted rooms for "+id);
    r.stream=true;
  }
}

const second={character:{handle:"Tidewalker",generated:true,joined:1,lastCommit:1}};
export function writeHost(target,{sites,releases,player,looks={},travel=false,accounts=false,voiceTest=false,liveTest=false}) {
  const games=resolve(target,"games"), play=resolve(target,"play");
  if (accounts) for (const release of releases) {
    if (!release.roomURL) release.managed=true;
  }
  buildDirectory(target,accounts ? null : player,looks,releases,travel || accounts,voiceTest,sites?.chamber,liveTest);
  const hosting={sites,releases:releases.map(({id,file,origin,three})=>({id,file,origin,three}))};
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
      bundled[body.character.handle]=createHash("sha256").update(JSON.stringify(body)).digest("hex");
    }
    const catalog={chamber:sites.chamber,releases:releases.map(({id,slug,name,description,bodies,file,repository,origin,commit,reviewId,rooms,duels,primaryCombat,voice,shell,stream,roomURL,managed})=>
      ({id,slug,name,description,bodies,file,repository,origin,commit,reviewId,rooms,duels,primaryCombat,voice,shell,stream,roomURL,managed,
        ...(managed && rooms && !roomURL ? {roster:landMaxSeats} : {})})),bundled};
    writeFileSync(resolve(target,"catalog.json"),JSON.stringify(catalog,null,2)+"\n");
    writeFileSync(resolve(play,"_headers"),"/*\n  Content-Security-Policy: frame-ancestors 'none'\n  Referrer-Policy: no-referrer\n");
  }
  if (travel && releases.some(row=>row.rooms)) {
    buildDirectory(target,Buffer.from(JSON.stringify(second)),{second:true,
      pets:{format:1,active:"bearded-dragon",sizes:{"bearded-dragon":85}}},releases,true,voiceTest,sites.chamber,liveTest);
  }
}

export async function servePreview(target,{sites,releases,player}) {
  const games=resolve(target,"games"), play=resolve(target,"play"), port=Number(new URL(sites.chamber).port);
  const hosting=JSON.parse(readFileSync(resolve(games,"releases.json")));
  const {serveTravel}=await import("./travel-server.mjs");
  const server=serveLands(games,hosting);
  if (releases.some(row=>row.rooms)) {
    if (JSON.parse(player).character.handle.toLowerCase()===second.character.handle.toLowerCase()) throw new Error("Use distinct players");
    const preview={origin:sites.chamber,releases,players:[JSON.parse(player),second]};
    if (releases.some(row=>row.roomURL)) {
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
