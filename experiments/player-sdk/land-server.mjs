// The operator assigns the origins. A land package cannot choose where it
// runs or which parent can receive its channel. This process needs no OBL keys.
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {createServer} from "node:http";
import {resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {checkVersion} from "./versions.mjs";

export function localSites(port) {
  if (!Number.isInteger(port) || port<1024 || port>65534) throw new Error("Choose a loopback port between 1024 and 65534");
  return {chamber:"http://127.0.0.1:"+port, lands:"http://localhost:"+(port+1)};
}

export function landOrigin({chamber,lands,workerLand},id) {
  const parent=new URL(chamber), base=new URL(lands);
  // Both origins are also emitted literally into a CSP source list.
  const dns=host=>host.length<=253 && host.split(".").every(label=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label));
  const local=parent.hostname==="127.0.0.1" && base.hostname==="localhost" &&
    parent.protocol==="http:" && base.protocol==="http:" && parent.port!==base.port;
  const secure=parent.protocol==="https:" && base.protocol==="https:" &&
    parent.hostname!==base.hostname && !parent.hostname.endsWith("."+base.hostname) &&
    !base.hostname.endsWith("."+parent.hostname);
  if (parent.origin!==chamber || base.origin!==lands || !(local || secure) ||
      !dns(parent.hostname) || !dns(base.hostname) || id.length+1+base.hostname.length>253 ||
      !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id) || id.length>48)
    throw new Error("Invalid land hosting origins");
  // A workers.dev deployment already has its own hostname. Only the
  // operator's named staging Worker may use this single-land setting.
  if (workerLand!==undefined) {
    if (!secure || workerLand!==id || base.port || !base.hostname.endsWith(".workers.dev") ||
        base.hostname.split(".").length!==4 || !base.hostname.startsWith(id+"-staging."))
      throw new Error("Invalid isolated staging Worker");
    return base.origin;
  }
  return base.protocol+"//"+id+"."+base.host;
}

// Keep exactly the verified bytes. Only serve exact frame paths from memory.
export function landHandler(dir,{sites,releases}) {
  const files=new Map();
  for (const {id,file,origin,three} of releases) {
    checkVersion(three);
    if (origin!==landOrigin(sites,id) || files.has(origin) ||
        !/^land-[a-z0-9-]+-[a-f0-9]{64}\.html$/.test(file)) throw new Error("Invalid release: "+id);
    const bytes=readFileSync(resolve(dir,file));
    const digest=createHash("sha256").update(bytes).digest("hex");
    if (file!=="land-"+id+"-"+digest+".html") throw new Error("Changed release: "+id);
    files.set(origin,{path:"/"+file,bytes});
  }
  const headers=landHeaders(sites.chamber);
  const scheme=new URL(sites.lands).protocol;
  return (req,res)=>{
    const release=files.get(scheme+"//"+req.headers.host);
    const refuse=status=>{res.writeHead(status,{"Cache-Control":"no-store"});res.end();};
    if (!release || req.url!==release.path) return refuse(404);
    if (req.method!=="GET" && req.method!=="HEAD") return refuse(405);
    if (req.headers["sec-fetch-dest"]!=="iframe" || req.headers.cookie || req.headers.authorization) return refuse(403);
    res.writeHead(200,headers);
    res.end(req.method==="HEAD" ? undefined : release.bytes);
  };
}

export function landHeaders(chamber) {
  return {
    "Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store",
    "X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer",
    "Permissions-Policy":"camera=(), microphone=(), geolocation=(), payment=(), fullscreen=()",
    "Content-Security-Policy":"sandbox allow-scripts allow-pointer-lock; frame-ancestors "+chamber+
      "; connect-src 'none'; worker-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'"
  };
}

// For HTTPS hosting, terminate TLS upstream and preserve the original Host.
export function serveLands(dir,catalog,port=Number(new URL(catalog.sites.lands).port)) {
  if (!Number.isInteger(port) || port<1024 || port>65535) throw new Error("Choose a loopback listener port");
  const server=createServer(landHandler(dir,catalog));
  server.listen(port,"127.0.0.1",()=>console.log("Serving isolated land files on loopback port",port));
  return server;
}

if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const dir=resolve(process.argv[2]);
  serveLands(dir,JSON.parse(readFileSync(resolve(dir,"releases.json"),"utf8")),
    process.argv[3] ? Number(process.argv[3]) : undefined);
}
