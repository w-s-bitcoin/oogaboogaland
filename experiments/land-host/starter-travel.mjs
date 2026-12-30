// Loopback only. Substitute two fixture accounts for GitHub, then use the
// Worker's session, grant and room-signing code against disposable SQLite.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { cookieNames, parseCookies } from "../../worker/src/cookies.js";
import { randomToken } from "../../worker/src/crypto.js";
import { createSession, upsertPlayerFromGitHub } from "../../worker/src/db.js";
import { handleLandTravel } from "../../worker/src/land-travel.js";

const handles=["ember","tide"];
const migration=name=>readFileSync(new URL("../../worker/migrations/"+name+".sql",import.meta.url),"utf8");

function database(DatabaseSync) {
  const raw=new DatabaseSync(":memory:");
  raw.exec(migration("0001_init"));
  raw.exec(migration("0058_land_travel"));
  // Default Oogas have no publications, moderation holds or appearance owners.
  raw.exec("CREATE TABLE character_published (player_id,handle,digest,movements,pets);"+
    "CREATE TABLE character_blocks (player_id); CREATE TABLE appearance_owners (player_id,token);"+
    "CREATE TABLE appearance_decisions (id,stamp); INSERT INTO appearance_decisions VALUES (1,'starter')");
  function statement(sql,values=[]) {
    return {
      bind:(...args)=>statement(sql,args),
      first:()=>raw.prepare(sql).get(...values) ?? null,
      run:()=>({meta:raw.prepare(sql).run(...values)})
    };
  }
  return {prepare:statement,batch:rows=>rows.map(row=>row.run()),close:()=>raw.close()};
}

async function launch(issuer,publicKey,release) {
  const src=fileURLToPath(new URL("./operator-preview.mjs",import.meta.url));
  const config=JSON.stringify({issuer,publicKey,releases:[release]});
  const child=spawn("deno",["run","--no-config","--no-prompt","--cached-only","--no-lock",
    "--allow-net=127.0.0.1",src,"--starter",config],{
    stdio:["pipe","pipe","inherit"],env:{...process.env,DENO_NO_UPDATE_CHECK:"1"}
  });
  const stop=()=>child.stdin.end();
  try {
    const ready=once(child.stdout,"data",{signal:AbortSignal.timeout(10000)});
    const closed=once(child,"exit").then(()=>{ throw Error("The local room stopped."); });
    const port=Number(String(await Promise.race([ready,closed])));
    if (!Number.isInteger(port) || port<1024 || port>65535) throw Error("Invalid local room port.");
    return {child,stop,roomURL:"ws://127.0.0.1:"+port+"/room/"+release.id};
  } catch (error) {
    stop();
    child.kill();
    if (error.code==="ENOENT") throw Error("Multiplayer needs Deno 2 on PATH. Omit --multiplayer to play solo.");
    throw error;
  }
}

export async function starterTravel(host,origin,{voice,duels,stream}) {
  const site=new URL(origin);
  if (site.hostname!=="127.0.0.1" || site.protocol!=="http:" || site.origin!==origin)
    throw Error("Test accounts require loopback.");
  const {DatabaseSync}=await import("node:sqlite").catch(()=>{throw Error("Multiplayer needs Node 22.13 or later.");});
  const keys=await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},true,["sign","verify"]);
  const publicKey=await crypto.subtle.exportKey("jwk",keys.publicKey);
  const DB=database(DatabaseSync);
  let active, closed=false;
  host.once("close",()=>{ closed=true; active?.stop(); DB.close(); });
  const env={DB,SITE_ORIGIN:origin,LAND_TRAVEL:"1",LAND_TRAVEL_KEY:randomToken(),
    LAND_ROOM_SIGNING_JWK:JSON.stringify(await crypto.subtle.exportKey("jwk",keys.privateKey)),
    LAND_TRAVEL_LIMITER:{limit:()=>({success:true})},OPEN_JOINING:"1",
    OOGATRON:{fetch:()=>Response.json({meta:{schema_version:3,org:"OogaBoogaX",
      generated_at:new Date().toISOString()},contributors:[]})}};
  const users=[];
  for (const login of handles) {
    const id=users.length+1;
    await upsertPlayerFromGitHub(DB,{login,id});
    const token=await createSession(DB,id,"local preview");
    const name="obl_starter_"+site.port+"_"+id, prefix="/_starter/"+id+"/";
    users.push({login,prefix,name,token,path:"/p"+id,admitted:false,
      cookie:name+"="+token+"; HttpOnly; SameSite=Strict; Path="+prefix});
  }
  async function install({id,slug,file,origin:land,repository,primaryCombat,multiplayer,proximityVoice,duelArena,gameplayBroadcast}) {
    if (multiplayer===false) throw Error("This land explicitly disables multiplayer in land.json.");
    if (voice && !proximityVoice) throw Error("Declare multiplayer and proximityVoice in land.json before enabling voice.");
    if (duels && !duelArena) throw Error("Declare multiplayer and a reviewed duelArena in land.json before enabling duels.");
    if (stream && (!multiplayer || !gameplayBroadcast))
      throw Error("Declare multiplayer and gameplayBroadcast in land.json before enabling Go Live.");
    const release={id,slug,file,origin:land,repository,primaryCombat,rooms:true,voice,duels:duels ? duelArena : null};
    const key=JSON.stringify(release);
    if (active?.key===key) return;
    const next=await launch(origin,publicKey,release);
    if (closed) { next.stop(); throw Error("Preview closed."); }
    active?.stop();
    active={...next,key};
    next.child.once("exit",()=>{
      if (!closed && active?.child===next.child) {
        console.error("The local room stopped. Restart the preview.");
        host.close();
      }
    });
    for (const user of users) user.admitted=false;
    env.LAND_TRAVEL_CATALOG={chamber:origin,releases:[{...release,roomURL:next.roomURL}]};
  }
  async function post(req,send) {
    const match=/^\/_starter\/([12])\/(request|exchange|room-identity)$/.exec(req.url);
    if (!active || !match || req.headers.origin!==origin || req.headers["content-type"]!=="application/json")
      return send(403,"Visit declined");
    const user=users[Number(match[1])-1], op=match[2], room=active;
    const cookie=parseCookies(req.headers.cookie).get(user.name);
    if (cookie!==user.token || (op==="room-identity" && !user.admitted)) return send(403,"Visit declined");
    try {
      let body="";
      for await (const chunk of req) {
        body+=chunk;
        if (body.length>2048) return send(413,"Request too large");
      }
      const url=new URL("/api/land-travel/"+op,origin);
      const request=new Request(url,{method:"POST",body,headers:{origin,"content-type":"application/json",
        cookie:cookieNames(origin).session+"="+cookie}});
      const result=await handleLandTravel(request,env,url);
      const text=await result.text();
      if (active!==room) return send(409,"Refresh for the new release.");
      if (result.ok && op==="exchange") user.admitted=true;
      send(result.status,text,"application/json");
    } catch { send(400,"Visit declined"); }
  }
  return {users,install,post,get roomURL(){return active.roomURL;}};
}
