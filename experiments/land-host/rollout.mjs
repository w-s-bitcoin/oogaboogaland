// Release coordinator. No builder entry points, GitHub writes, deploys
// or production credentials. The only public directories are play/ and games/.
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, readdirSync,
  rmSync, unlinkSync, watchFile, writeFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { writeAdapters } from "../player-sdk/build.mjs";
import { equipmentMarkup } from "../player-sdk/assemble.mjs";
import { adapterFile, archives, checkVersion, defaultThree, primaryCombat, sdkVersion } from "../player-sdk/versions.mjs";
import { requireThreeClear } from "../player-sdk/three-maintenance.mjs";
import { landCombat, landCombatProfiles } from "../../worker/src/land-combat.js";
import { PROTOCOL } from "../../worker/src/land-room.js";
import { digest } from "../player-sdk/package.mjs";
import { installLands, readLand } from "../player-sdk/release.mjs";
import { landHandler } from "../player-sdk/land-server.mjs";
import { loadThree } from "../player-sdk/runtime.mjs";
import { reviews, reviewedLand } from "./review.mjs";
import { BuilderDesk } from "./builders.mjs";
import { localAdmissions } from "./travel-server.mjs";
import { approvedRegistry, plan, registry } from "./rollout-plan.mjs";
import { approveRooms, approveShells, servePreview, writeHost } from "./host-output.mjs";

const here=dirname(fileURLToPath(import.meta.url)), root=resolve(here,"../..");
const store=resolve(root,"untracked/land-rollouts"), cache=resolve(root,"untracked/breakwater");
const candidate=resolve(store,"candidate"), player=()=>readFileSync(resolve(root,"src/characters-baked/w-s-bitcoin.json"));
const json=value=>JSON.stringify(value,null,2)+"\n";
const read=file=>JSON.parse(readFileSync(file,"utf8"));
const run=(...args)=>execFileSync(process.execPath,args,{cwd:root,stdio:"inherit"});
const outputs=[...landCombatProfiles.map(p=>adapterFile(p.version)),"ooga-controls.html","ooga-controls.css"];
function fingerprint(dir) {
  const files=outputs.map(file=>digest(readFileSync(resolve(dir,file))));
  return digest(json({files,archives,defaultThree,landCombatProfiles,equipment:equipmentMarkup()}));
}
function pinSDK(hash) {
  const dir=resolve(store,"sdk",sdkVersion);
  if (!existsSync(dir)) {
    mkdirSync(dirname(dir),{recursive:true});
    const tmp=mkdtempSync(resolve(dirname(dir),"build-"));
    for (const file of outputs) copyFileSync(resolve(candidate,file),resolve(tmp,file));
    writeFileSync(resolve(tmp,"sha256"),hash);
    renameSync(tmp,dir);
  }
  if (readFileSync(resolve(dir,"sha256"),"utf8")!==hash || fingerprint(dir)!==hash)
    throw Error("SDK "+sdkVersion+" is immutable. Bump sdkVersion for changed bytes.");
}

// Exercise each installed origin, route and admission with a local public
// fixture. Never import or run a land's JS in the operator process.
function checkLand(games,sites,release) {
  const {id,origin,file,slug}=release;
  let status;
  landHandler(games,{sites,releases:[release]})({
    url:"/"+file,method:"HEAD",headers:{host:new URL(origin).host,"sec-fetch-dest":"iframe"}
  },{writeHead:code=>{status=code;},end(){}});
  if (status!==200) throw Error("Frame check failed for "+id);
  const admit=localAdmissions([release],{character:{generated:true,handle:"Visitor"}});
  const verifier=randomBytes(32).toString("base64url");
  const challenge=createHash("sha256").update(verifier).digest("base64url");
  const dest={id,file,origin,path:"/x/"+(slug || id),revision:null};
  for (const op of ["exchange","room"]) {
    const request=admit(op==="room" ? "room-request" : "request",{...dest,challenge});
    const arrival=request && admit(op,{...dest,code:request.code,verifier});
    if (op==="room" && !release.rooms ? arrival : arrival?.id!==id)
      throw Error("Admission check failed for "+id);
  }
}

function active(dir) {
  const path=resolve(dir,"current.json");
  if (!existsSync(path)) return null;
  const {snapshot,sha256}=read(path);
  if (!/^snapshot-[a-zA-Z0-9]+$/.test(snapshot)) throw Error("Invalid release pointer");
  const target=resolve(dir,snapshot), bytes=readFileSync(resolve(target,"state.json"));
  if (digest(bytes)!==sha256) throw Error("Changed release record");
  return {target,state:JSON.parse(bytes)};
}

function configFor(input,desk) {
  if (desk) return approvedRegistry(input,desk);
  if (input.stage!==undefined || input.mode==="accounts") throw Error("Choose a builder environment");
  return registry(input);
}

function prepare(config,registryPath,dir,rollback,desk) {
  const {sites,accounts}=config, installed=active(dir), previous=installed?.state;
  if (previous && previous.stage!==config.stage) throw Error("Use a separate channel for each builder environment");
  const revision=()=>desk?.db.prepare("PRAGMA data_version").get().data_version;
  const before=revision();
  const registryHash=digest(json(config));
  if (rollback && previous?.registryHash!==registryHash) throw Error("Use the installed registry for rollback");
  const files=resolve(dir,"files"), runtimes=new Map();
  mkdirSync(files,{recursive:true});
  mkdirSync(cache,{recursive:true});
  const target=mkdtempSync(resolve(dir,"snapshot-")), games=resolve(target,"games");
  mkdirSync(games);
  mkdirSync(resolve(target,"play"));
  let promoted=false;
  try {
    run("scripts/build.mjs");
    const adapters=writeAdapters(candidate), hash=fingerprint(candidate);
    if (rollback && previous?.hash!==hash) throw Error("Use the current SDK checkout for rollback");
    const runtime=(version,combat)=>{
      if (!runtimes.has(version)) {
        try { runtimes.set(version,loadThree(cache,version).script); }
        catch (error) { throw Object.assign(Error("Runtime check failed: "+error.message),{code:"RUNTIME"}); }
      }
      return runtimes.get(version)+"\n;\n"+adapters.get(combat);
    };
    function install(row) {
      const {id,local,reviewId}=row;
      const pkg=local ? readLand(resolve(dirname(registryPath),local)) : reviewedLand(reviewId,{accounts});
      if (pkg.manifest.id!==id || pkg.manifest.repository!==row.repository) throw Error("Unapproved repository or land ID");
      const [release]=installLands(games,[pkg],runtime,sites,row.primaryCombat);
      if (pkg.review) {
        release.commit=pkg.review.commit;
        release.sourcePath="/tree/"+pkg.review.commit;
        release.reviewId=reviewId;
      }
      approveRooms([release],row.rooms ? [id] : [],row.voice ? [id] : [],row.duels ? [id] : []);
      approveShells([release],row.shell ? [id] : [],sites,row.stream ? [id] : []);
      return {release,local,version:sdkVersion,hash,primaryCombat:release.primaryCombat,roomProtocol:PROTOCOL};
    }
    const state=plan(config,previous,sdkVersion,install,rollback,desk);
    state.stage=config.stage;
    state.hash=hash;
    state.registryHash=registryHash;
    console.table(state.report);
    const releases=state.entries.map(({current})=>current.release);
    if (!releases.length) throw Error("No eligible managed lands. No snapshot published.");
    for (const {current} of state.entries) {
      if (current.release.rooms && current.roomProtocol!==PROTOCOL)
        throw Error("Keep a compatible room service for "+current.release.id);
      if (landCombat(current.release.primaryCombat).version!==current.primaryCombat)
        throw Error("Mismatched combat revision for "+current.release.id);
    }
    // Keep rejected package bytes out of the served set, including failed grants.
    const selected=new Set(releases.map(r=>r.file));
    for (const file of readdirSync(games)) if (!selected.has(file)) unlinkSync(resolve(games,file));
    for (const release of releases) {
      const saved=resolve(files,release.file), path=resolve(games,release.file);
      if (!existsSync(path)) copyFileSync(saved,path);
      checkLand(games,sites,release);
      if (!existsSync(saved)) copyFileSync(path,saved);
      else if (digest(readFileSync(saved))!==digest(readFileSync(path))) throw Error("Changed rollback artifact");
    }
    if (!runtimes.size) runtime(defaultThree,primaryCombat);
    for (const version of runtimes.keys()) for (const combat of adapters.keys())
      run(resolve(here,"contract.mjs"),"--candidate","--three="+version,"--combat="+combat);
    run("--test","worker/test/land-travel.test.mjs");
    if (fingerprint(candidate)!==hash) throw Error("Candidate changed during checks");
    pinSDK(hash);
    // Keep the loopback character matched to the page through later source updates.
    const fixture=accounts ? null : player();
    if (fixture) writeFileSync(resolve(target,"visitor.json"),fixture);
    writeHost(target,{sites,releases,player:fixture,travel:!accounts,accounts});
    state.outputs=Object.fromEntries(["games/releases.json","play/index.html","play/bifrost.html",
      ...(accounts ? ["catalog.json","play/_headers"] : ["visitor.json"]),
      ...(!accounts && releases.some(row=>row.rooms) ? ["play/second.html"] : [])]
      .map(file=>[file,digest(readFileSync(resolve(target,file)))]));
    // Approval and suspension can change while the contracts run. Fail closed
    // and hold the ledger steady through the atomic pointer replacement.
    if (desk) desk.db.exec("BEGIN IMMEDIATE");
    if (before!==revision() || registryHash!==digest(json(configFor(read(registryPath),desk))))
      throw Error("Registry or approvals changed during checks. Stage again.");
    if (state.report.some(row=>row.reason)) process.exitCode=2;
    if (previous && json(previous)===json(state)) {
      console.log("Already staged in",installed.target);
      return;
    }
    const bytes=json(state);
    writeFileSync(resolve(target,"state.json"),bytes);
    writeFileSync(resolve(dir,"next.json"),json({snapshot:basename(target),sha256:digest(bytes)}));
    renameSync(resolve(dir,"next.json"),resolve(dir,"current.json"));
    promoted=true;
    console.log("Staged SDK",sdkVersion,"in",target);
  } finally {
    if (desk?.db.isTransaction) desk.db.exec("ROLLBACK");
    if (!promoted) rmSync(target,{recursive:true,force:true});
  }
}

const [command,path,id,...extra]=process.argv.slice(2);
if (!path || !["release","rollback","status","serve","watch"].includes(command) ||
    extra.length || (command==="rollback")!==!!id)
  throw Error("Usage: node experiments/land-host/rollout.mjs release|status|serve|watch|rollback <registry.json> [rollback-id]");
if (command==="watch") {
  // Each run imports the new checkout in a fresh process. No automatic deployment.
  let queued;
  const schedule=()=>{
    clearTimeout(queued);
    queued=setTimeout(()=>{
      try { run(process.argv[1],"release",resolve(path)); }
      catch (err) { console.error(err.status===2 ? "Some lands need attention" : "Release failed. Retaining the previous snapshot."); }
    },1000);
  };
  const files=[resolve(here,"../player-sdk/versions.mjs"),resolve(path)];
  const {stage}=read(path);
  if (["local","staging","production"].includes(stage)) files.push(resolve(reviews,stage+"-builders.sqlite"));
  for (const file of files) watchFile(file,{interval:1000},schedule);
  schedule();
} else {
  const input=read(path), desk=input.stage===undefined ? null : new BuilderDesk(input.stage);
  const config=configFor(input,desk), dir=resolve(store,config.mode,config.channel);
  if (command==="status" || command==="serve") {
    desk?.close();
    const installed=active(dir);
    if (!installed) throw Error("Release this channel first");
    const {state,target}=installed;
    console.table(state.report);
    console.log("SDK",state.version,state.hash,target);
    if (command==="serve") {
      if (config.accounts) throw Error("Only previews can use local visitors");
      for (const entry of state.entries) checkVersion(entry.current.release.three);
      if (state.registryHash!==digest(json(config))) throw Error("Registry changed. Stage a new release first.");
      for (const [file,hash] of Object.entries(state.outputs))
        if (digest(readFileSync(resolve(target,file)))!==hash) throw Error("Changed preview file: "+file);
      await servePreview(target,{sites:state.sites,releases:state.entries.map(row=>row.current.release),
        player:readFileSync(resolve(target,"visitor.json"))});
    }
  } else {
    if (config.accounts) await requireThreeClear();
    mkdirSync(dir,{recursive:true});
    const lock=resolve(store,"running");
    writeFileSync(lock,String(process.pid),{flag:"wx"});
    try { prepare(config,resolve(path),dir,id,desk); }
    finally { desk?.close(); unlinkSync(lock); }
  }
}
