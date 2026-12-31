#!/usr/bin/env node
// Create or reopen a separate builder project. Only local visitors can enter.
// Serve installed bytes on a second loopback origin, never the project directory.
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { createServer } from "node:http";
import { once } from "node:events";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { Script } from "node:vm";
import { packaged, starterAssets } from "../player-sdk/installer-assets.mjs";
import { localSites, landHandler } from "../player-sdk/land-server.mjs";
import { installLands, readLand, validateLand } from "../player-sdk/release.mjs";
import { defaultThree, sdkVersion } from "../player-sdk/versions.mjs";

// The CLI can change without repinning games to a different SDK.
export const starterVersion="1.6.0";
// Keep the same trusted capture, chat controls and offline media adapter as the chamber.
export const streamScripts=["src/js/shown.js","src/js/chat-hosts.js","src/ooga-chat/ooga-chat-config.js",
  "src/ooga-chat/ooga-chat-fixtures.js","experiments/land-host/live-fixture.js",
  "experiments/land-host/broadcast.js","experiments/land-host/starter-live.js",
  "src/js/gameplay-capture.js","src/js/chat-gameplay.js"];
const command=packaged ? "npx --offline --yes ./create-obl-land-"+starterVersion+".tgz" : "npm run land --";
const help=command+" sunspire [--multiplayer] [--voice | --voice-test] [--duels] [--stream] [--port=8170]\n"+
  command+" sunspire --release-workflow\n"+
  command+" sunspire --release=v1.0.0 --commit=<40-character SHA> --out=./release\n"+
  "Use --multiplayer for two local accounts and a verified room (Node 22.13+ and Deno 2).\n"+
  "--voice, --voice-test (silent tones), --duels and --stream (local Ooga Chat Go Live) each enable multiplayer.\nA bare name creates a folder "+
  (packaged ? "in the current directory." : "beside the SDK checkout.")+" You can also give a folder path. Run again to reopen.";
const read=name=>readFileSync(new URL(name,import.meta.url),"utf8");

// An explicit, local-only install in an existing project. Never replace a
// builder's workflow or follow a redirect out of the repository.
export function releaseWorkflow(dir) {
  const github=join(dir,".github"), workflows=join(github,"workflows");
  for (const path of [dir,join(dir,"ooga"),join(dir,"ooga","connected")])
    if (!lstatSync(path).isDirectory()) throw Error("Expected an existing land project.");
  const {manifest}=readLand(join(dir,"ooga","connected"));
  if (/^your-handle\//i.test(manifest.repository)) throw Error("Set your GitHub repository in land.json first.");
  for (const path of [github,workflows]) {
    if (!existsSync(path)) mkdirSync(path);
    if (!lstatSync(path).isDirectory()) throw Error("Expected a regular workflow directory.");
  }
  const files=[[join(github,"obl-package.mjs"),read("../player-sdk/owner-package.mjs")],
    [join(workflows,"obl-land.yml"),read("owner-release.yml")]];
  for (const [file,text] of files) {
    const stat=lstatSync(file,{throwIfNoEntry:false});
    if (stat && (!stat.isFile() || readFileSync(file,"utf8")!==text)) throw Error("Review existing file: "+file);
  }
  for (const [file,text] of files) if (!existsSync(file)) writeFileSync(file,text,{flag:"wx"});
  return manifest.repository;
}

export function project(dir,multiplayer=false,{voice,duels,stream}={}) {
  if (voice || duels || stream) multiplayer=true;
  const connected=join(dir,"ooga","connected");
  if (existsSync(dir)) {
    if (!lstatSync(dir).isDirectory()) throw Error("Choose a project directory.");
    if (readdirSync(dir).length) {
      const ooga=join(dir,"ooga");
      if (!existsSync(ooga) || !lstatSync(ooga).isDirectory() || !existsSync(connected))
        throw Error("Folder already contains files. Choose a new name or reopen an existing land.");
      return {connected,created:false};
    }
  }

  const id=basename(dir);
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id) || id.length>48 || id.startsWith("world-"))
    throw Error("Use a short lower-case land name like sunspire or misty-cove (up to 48 characters, no world- prefix).");
  const name=id.split("-").map(word=>word[0].toUpperCase()+word.slice(1)).join(" ");
  const manifest=validateLand({protocol:1,id,name,description:"Light a beacon on a floating island above the clouds.",
    repository:"your-handle/"+id,...(multiplayer ? {multiplayer:true} : {}),
    ...(voice ? {proximityVoice:true} : {}),
    ...(stream ? {gameplayBroadcast:true} : {}),
    ...(duels ? {duelArena:{name:"Beacon Meadow",x:[-4,4],z:[-1,6.5],floor:0}} : {})});
  const files={"land.json":JSON.stringify(manifest,null,2)+"\n","body.html":read("starter/body.html").replaceAll("LAND_NAME",name),
    "style.css":read("starter/style.css"),"game.js":read("starter/game.js")};
  mkdirSync(connected,{recursive:true});
  for (const [file,data] of Object.entries(files)) writeFileSync(join(connected,file),data,{flag:"wx"});
  const guide=read("starter/README.md").replaceAll("LAND_NAME",name).replaceAll("LAND_ID",id).replaceAll("LAND_COMMAND",command);
  writeFileSync(join(dir,"README.md"),guide,{flag:"wx"});
  return {connected,created:true};
}

function preview(connected,sites,runtime) {
  const pkg=readLand(connected);
  const dir=mkdtempSync(join(tmpdir(),"obl-preview-"));
  try {
    const releases=installLands(dir,[pkg],runtime,sites);
    const [{id,slug=id,origin,file}]=releases;
    const src=origin+"/"+file;
    // Only validated routes and the installer-generated filename enter the parent.
    const html=read("starter-host.html").replace("FRAME_URL",src).replace("LAND_ID",id);
    return {html,src,release:releases[0],path:"/x/"+slug,serve:landHandler(dir,{sites,releases})};
  } catch (error) {
    // Give the author a line in their file rather than in the combined SDK.
    if (error instanceof SyntaxError) new Script(pkg.script,{filename:join(connected,"game.js")});
    throw error;
  } finally { rmSync(dir,{recursive:true,force:true}); }
}

function diagnostic(error) {
  if (error instanceof SyntaxError && error.stack.includes("game.js:"))
    return error.stack.split("\n").slice(0,5).join("\n");
  return error.message;
}

// Reserve both origins before publishing a URL. Concurrent previews keep their own ports.
export async function listenPair(requested) {
  for (let port=requested ?? 8170; ; port+=2) {
    const sites=localSites(port), host=createServer(), games=createServer();
    try {
      await once(host.listen(port,"127.0.0.1"),"listening");
      await once(games.listen(port+1,"127.0.0.1"),"listening");
      host.once("close",()=>games.close());
      return {host,games,sites};
    } catch (error) {
      if (host.listening) host.close();
      if (games.listening) games.close();
      if (error.code!=="EADDRINUSE") throw error;
      if (requested!==undefined || port>=8230) throw Error("Preview port in use. Choose another pair with --port or omit it.");
    }
  }
}

export async function start(dir,port,multiplayer=false,options={}) {
  const features={voice:!!(options.voice || options.voiceTest),duels:!!options.duels,
    voiceTest:!!options.voiceTest,stream:!!options.stream};
  const started=performance.now();
  const {host,games,sites}=await listenPair(port);
  try { return await serveProject(dir,host,games,sites,started,multiplayer || features.voice || features.duels || features.stream,features); }
  catch (error) { host.close(); throw error; }
}

async function serveProject(dir,host,games,sites,started,multiplayer,features) {
  const address=new URL(sites.chamber).host;
  const {connected,created}=project(dir,multiplayer,features);
  console.log(created ? "Created" : "Reopening",dir);
  console.log("Preparing SDK",sdkVersion,"and Three.js",defaultThree);
  const {three,adapters}=starterAssets();
  const build=()=>preview(connected,sites,(_,combat)=>three+"\n;\n"+adapters.get(combat));
  let current=build();
  const travel=multiplayer && await (await import("./starter-travel.mjs")).starterTravel(host,sites.chamber,features);
  if (travel) await travel.install(current.release);
  // All account and room traffic belongs to the parent. The sandbox only
  // sees the normal SDK visitor and public snapshots over its MessagePort.
  const scripts=travel ? [read("../../worker/src/land-wire.js").replaceAll("export ",""),
    features.voice ? read("voice-panel.js") : "",features.duels ? read("duel-panel.js") : "",
    ...(features.stream ? streamScripts.map(path=>read("../../"+path)) : []),
    read("starter-panel.js"),
    read("travel.js"),read("../../worker/src/land/peer.js"),read("room-client.js"),read("starter-host.js")].join("\n;\n") : read("starter-host.js");
  let refreshing;
  async function refresh() {
    const next=build();
    if (travel) await travel.install(next.release);
    current=next;
  }
  games.on("request",(req,res)=>current.serve(req,res));
  host.on("request",async(req,res)=>{
    const send=(status,body,type="text/plain")=>{
      res.writeHead(status,{"Content-Type":type+"; charset=utf-8","Cache-Control":"no-store",
        "Permissions-Policy":"camera=(), geolocation=(), microphone="+(features.voice && !features.voiceTest ? "(self)" : "()"),
        "X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer",
        "Content-Security-Policy":"default-src 'none'; script-src 'self'; style-src 'self'; img-src data:; "+
          (travel ? "connect-src 'self' "+travel.roomURL+"; " : "")+
          "base-uri 'none'; frame-ancestors 'none'; frame-src "+current.src});
      res.end(body);
    };
    if (req.headers.host!==address) return send(403,"Forbidden");
    if (travel && req.method==="POST") return travel.post(req,send);
    if (req.method!=="GET") return send(403,"Forbidden");
    if (features.voice && req.url==="/land-voice.js") return send(200,read("../player-sdk/land-voice.js"),"text/javascript");
    if (req.url==="/guest.js") return send(200,scripts,"text/javascript");
    if (req.url==="/guest.css") return send(200,read("starter-host.css"),"text/css");
    const user=travel && travel.users.find(u=>req.url===u.path+current.path);
    if (!user && req.url!=="/" && req.url!==current.path) return send(404,"No such preview");
    try {
      refreshing??=refresh().finally(()=>{refreshing=null;});
      await refreshing;
    }
    catch (error) {
      const message=diagnostic(error);
      console.error(message);
      return send(422,message+"\n\nFix the project and refresh this page.");
    }
    let html=current.html;
    if (user) {
      res.setHeader("Set-Cookie",user.cookie);
      const info={handle:user.login,prefix:user.prefix,roomURL:travel.roomURL,path:current.path,
        stream:features.stream ? {viewer:user===travel.users[1],host:travel.users[0].login,
          listener:travel.users[1].path+current.path} : null,
        voice:features.voice,duels:features.duels ? current.release.duelArena : null,
        tone:features.voiceTest ? (user===travel.users[0] ? 500 : 750) : 0};
      html=html.replace("<body>",'<body data-preview="'+Buffer.from(JSON.stringify(info)).toString("base64")+'">');
    }
    send(200,html,"text/html");
  });
  const url=sites.chamber+current.path;
  console.log("\n  Unofficial local preview  "+url+"\n  Edit "+join(connected,"game.js")+
    "\n  Ready in "+((performance.now()-started)/1000).toFixed(1)+"s. Save and refresh to play. Ctrl+C stops the preview.\n");
  const players=travel ? travel.users.map(user=>sites.chamber+user.path+current.path) : [];
  if (travel) {
    console.log("Local test accounts only. Open both links and choose Join shared room.");
    for (const [i,link] of players.entries()) console.log("  "+travel.users[i].login+"  "+link);
    if (features.voiceTest) console.log("Voice test uses silent tones. Microphone access is disabled.");
    if (features.stream) console.log("Ooga Chat preview only. Keep both windows visible. Go Live as ember and Watch gameplay as tide.");
    if (features.duels) console.log("Select the other player to challenge them in "+current.release.duelArena.name+".");
    if (!current.release.multiplayer) console.log("Preview only. Set multiplayer to true in land.json to request hosted rooms.");
  }
  return {url,host,players};
}

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1])===fileURLToPath(import.meta.url)) {
  try {
    const {values,positionals}=parseArgs({allowPositionals:true,options:{
      port:{type:"string"},help:{type:"boolean"},multiplayer:{type:"boolean"},
      release:{type:"string"},commit:{type:"string"},out:{type:"string"},"release-workflow":{type:"boolean"},
      voice:{type:"boolean"},"voice-test":{type:"boolean"},duels:{type:"boolean"},stream:{type:"boolean"}}});
    if (values.help) console.log(help);
    else {
      const [target]=positionals;
      if (positionals.length!==1 || !target) throw Error(help);
      const dir=resolve(!packaged && target===basename(target) ? ".." : ".",target);
      if (values["release-workflow"]) {
        if (Object.keys(values).length!==1) throw Error("Run --release-workflow separately.");
        console.log("Prepared .github/obl-package.mjs and .github/workflows/obl-land.yml for",releaseWorkflow(dir));
        console.log("Review and commit both files with ooga/connected. Pushing a stable vX.Y.Z tag publishes the package for review.");
      } else if (["release","commit","out"].some(k=>k in values)) {
        const {submission}=await import("../player-sdk/package.mjs");
        const request=submission(join(dir,"ooga","connected"),values.release,values.commit,values.out);
        console.log("Attach obl-land.json.gz to",request.repository,request.tag,
          "and send submission.json to the reviewer. SHA-256",request.sha256);
      } else await start(dir,values.port===undefined ? undefined : Number(values.port),values.multiplayer,
        {voice:values.voice,voiceTest:values["voice-test"],duels:values.duels,stream:values.stream});
    }
  } catch (error) {
    console.error(diagnostic(error));
    process.exitCode=1;
  }
}
