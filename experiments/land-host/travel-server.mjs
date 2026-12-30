// Loopback stand-in for the OBL host. Each fixture has its own admission
// service, fixed by the builder. No login, cookies or live OBL calls.
import {createHash,randomBytes} from "node:crypto";
import {readFileSync} from "node:fs";
import {createServer} from "node:http";
import {resolve} from "node:path";

const hash=(value,format="hex")=>createHash("sha256").update(value).digest(format);
const nonce=()=>randomBytes(32).toString("base64url");
const token=value=>typeof value==="string" && /^[\w-]{43}$/.test(value);

export function localAdmissions(releases,body,now=Date.now) {
  const revision=body.character.generated ? null : hash(JSON.stringify(body)), handle=body.character.handle;
  const codes=new Map(), catalog=new Map();
  for (const release of releases) {
    const {id,file,origin}=release;
    catalog.set(id,{file,origin,path:"/x/"+(release.slug || id),subject:nonce(),rooms:release.rooms===true});
  }
  return function admit(op,request) {
    if (!request || typeof request!=="object") return null;
    const {id,file,path,challenge,verifier,code}=request;
    const land=catalog.get(id), time=now();
    if (!land || !land.origin || land.origin!==request.origin || land.file!==file || land.path!==path) return null;
    const room=op==="room-request" || op==="room";
    if (room && !land.rooms) return null;
    if (op==="request" || op==="room-request") {
      if (!token(challenge) || request.revision!==revision) return null;
      for (const [key,value] of codes) if (value.until<=time) codes.delete(key);
      if (codes.size>=32) return null;
      const key=nonce();
      codes.set(key,{land,room,challenge,until:time+30000});
      return {code:key};
    }
    if ((op!=="exchange" && op!=="room") || !token(code) || !token(verifier)) return null;
    const grant=codes.get(code);
    if (!grant || grant.land!==land || grant.room!==room || grant.until<=time ||
        grant.challenge!==hash(verifier,"base64url")) return null;
    // No await between validation and consumption. Only a public description
    // of this local arrival leaves the host, never a reusable credential.
    codes.delete(code);
    return {mode:"local",id,subject:land.subject,handle,revision};
  };
}

export function travelFiles(play,releases) {
  const files=new Map();
  if (releases.some(r=>r.voice)) files.set("/land-voice.js",readFileSync(resolve(play,"land-voice.js")));
  const page=readFileSync(resolve(play,"bifrost.html"));
  for (const path of ["/","/index.html","/bifrost.html"]) files.set(path,page);
  for (const slug of ["",...releases.map(r=>r.slug || r.id)]) {
    const entry=readFileSync(resolve(play,"x",slug,"index.html"));
    files.set("/x/"+slug,entry);
    if (slug) files.set("/x/"+slug+"/",entry);
  }
  return files;
}

export function serveTravel(play,releases,body,origin) {
  const admit=localAdmissions(releases,body);
  const {host:address,port}=new URL(origin);
  const files=travelFiles(play,releases);
  const server=createServer(async (req,res)=>{
    const reply=(status,type="text/plain",payload="")=>{
      res.writeHead(status,{"Content-Type":type+"; charset=utf-8","Cache-Control":"no-store",
        "X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer",
        "Content-Security-Policy":"frame-ancestors 'none'"});
      res.end(payload);
    };
    if (req.headers.host!==address) return reply(403);
    if (req.method==="GET" || req.method==="HEAD") {
      const file=files.get(req.url.split("?")[0]);
      return file ? reply(200,"text/html",file) : reply(404);
    }
    if (req.method!=="POST" || req.headers.origin!==origin ||
        req.headers["content-type"]!=="application/json") return reply(403);
    const route=/^\/_travel\/(request|exchange)$/.exec(req.url);
    if (!route) return reply(404);
    try {
      let text="";
      req.setEncoding("utf8");
      for await (const part of req) {
        if (text.length+part.length>2048) return reply(413);
        text+=part;
      }
      const result=admit(route[1],JSON.parse(text));
      return result ? reply(200,"application/json",JSON.stringify(result)) : reply(403);
    } catch { return reply(400); }
  });
  server.listen(Number(port),"127.0.0.1",()=>console.log("Local travel preview",origin+"/x/"));
  return server;
}
