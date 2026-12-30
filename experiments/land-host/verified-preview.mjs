// Two simulated GitHub sign-ins, actual OBL route handlers and migrations.
// The local URLs choose test accounts only on loopback. No real credentials,
// remote identity provider, persistent keys or database are used here.
import {createServer} from "node:http";
import {spawn} from "node:child_process";
import {readFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {memoryD1} from "../../worker/test/cloudflare-host.mjs";
import {routeFixture} from "../../worker/test/routes.mjs";
import {randomToken,sha256Hex} from "../../worker/src/crypto.js";
import {cookieNames} from "../../worker/src/cookies.js";
import {travelFiles} from "./travel-server.mjs";

async function fixtureLogin(env,cast,index) {
  const {worker}=routeFixture({cast,fetcher:async url=>{
    if (url==="https://github.com/login/oauth/access_token") return Response.json({access_token:"fixture"});
    if (url==="https://api.github.com/user") return Response.json({type:"User",id:100+index,login:cast[index].handle});
    throw new Error("Unexpected fixture request");
  }});
  const request=(path,options)=>worker.fetch(new Request(env.SITE_ORIGIN+path,options),env);
  const start=await request("/auth/login");
  const state=new URL(start.headers.get("location")).searchParams.get("state");
  const finish=await request("/auth/callback?code=fixture&state="+state,{
    headers:{cookie:start.headers.get("set-cookie").split(";")[0]}
  });
  const name=cookieNames(env.SITE_ORIGIN).session;
  const cookie=finish.headers.getSetCookie().find(c=>c.startsWith(name+"="))?.split(";")[0];
  if (!cookie) throw new Error("Local sign-in failed for "+cast[index].handle);
  return (op,body)=>request("/api/land-travel/"+op,{
    method:"POST",headers:{origin:env.SITE_ORIGIN,cookie,"content-type":"application/json"},body
  });
}

export async function serveVerifiedPreview(play,{origin,releases,players},assets) {
  const {hostname,port,host}=new URL(origin);
  if (hostname!=="127.0.0.1") throw new Error("Test accounts require loopback");
  const keys=await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},true,["sign","verify"]);
  const publicKey=await crypto.subtle.exportKey("jwk",keys.publicKey);
  const files=travelFiles(play,releases), bundled=Object.create(null);
  files.set("/second.html",readFileSync(play+"/second.html"));
  for (const path of files.keys()) if (path.startsWith("/x/")) files.set("/second"+path,files.get("/second.html"));
  for (const body of players) {
    if (body.character.generated) continue;
    const text=JSON.stringify(body), hash=await sha256Hex(text);
    bundled[body.character.handle]=hash;
    files.set("/_travel/body/"+hash,text);
  }
  const env={DB:memoryD1(new URL("../../worker/migrations/",import.meta.url)),SITE_ORIGIN:origin,
    GITHUB_CLIENT_ID:"fixture",LAND_TRAVEL:"1",LAND_TRAVEL_KEY:randomToken(),
    LAND_ROOM_SIGNING_JWK:JSON.stringify(await crypto.subtle.exportKey("jwk",keys.privateKey)),
    LAND_TRAVEL_CATALOG:{chamber:origin,releases,bundled},LAND_TRAVEL_LIMITER:{limit:async()=>({success:true})}};
  const cast=players.map(({character:{handle}})=>({handle,github_login:handle,
    joined_at:"2026-09-01T00:00:00Z",last_commit_at:"2026-10-01T00:00:00Z"}));
  const sessions=await Promise.all(cast.map((_,i)=>fixtureLogin(env,cast,i)));
  const chamber=createServer(async (req,res)=>{
    const reply=(status,payload="",type="application/json")=>{
      res.writeHead(status,{"Content-Type":type+"; charset=utf-8","Cache-Control":"no-store",
        "X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer",
        "Content-Security-Policy":"frame-ancestors 'none'"});
      res.end(payload);
    };
    if (req.headers.host!==host) return reply(403);
    const path=req.url.split("?")[0];
    if (req.method==="GET" && files.has(path))
      return reply(200,files.get(path),path==="/land-voice.js" ? "text/javascript" :
        path.startsWith("/_travel/body/") ? "application/json" : "text/html");
    const match=/^(\/second)?\/_travel\/(request|exchange|room-identity)$/.exec(req.url);
    if (!match || req.method!=="POST" || req.headers.origin!==origin ||
        req.headers["content-type"]!=="application/json") return reply(403);
    try {
      let body="";
      for await (const chunk of req) {
        body+=chunk;
        if (body.length>2048) return reply(413);
      }
      const result=await sessions[match[1] ? 1 : 0](match[2],body);
      if (!result.ok) return reply(result.status);
      const data=await result.json();
      // Keep the normal preview banner and guest path. Room proofs are
      // forwarded unchanged and are independently verified by the operator.
      if (match[2]==="exchange") data.mode="local";
      reply(200,JSON.stringify(data));
    } catch { reply(500); }
  });
  const rooms=releases.filter(r=>r.roomURL);
  const address=new URL(rooms[0].roomURL);
  const child=spawn("deno",["run","--no-prompt","--no-config","--allow-net="+address.host,
    fileURLToPath(new URL("./operator-preview.mjs",import.meta.url))],{stdio:["pipe","inherit","inherit"]});
  child.stdin.end(JSON.stringify({issuer:origin,releases:rooms,publicKey}));
  child.once("exit",code=>{ process.exitCode=code || 0; chamber.close(); assets.close(); env.DB.raw.close(); });
  chamber.listen(Number(port),hostname,()=>{
    for (const release of rooms) {
      const path="/x/"+(release.slug || release.id);
      console.log("OBL fixture players",origin+path,origin+"/second"+path);
    }
  });
}
