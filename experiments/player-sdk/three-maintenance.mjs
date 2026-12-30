// Operator-only checks. No fetched code runs here, and a candidate never changes the live pin.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { compareSDK, defaultThree, sdkVersion, threeSHA512 } from "./versions.mjs";

const registry="https://registry.npmjs.org/three/";
async function json(url,request) {
  const response=await request(url,{redirect:"error",signal:AbortSignal.timeout(15000),
    headers:{"User-Agent":"OBL-land-sdk"}});
  if (!response.ok) throw Error("Cannot verify "+url+" (HTTP "+response.status+")");
  return response.json();
}
async function metadata(tag,request) {
  const {name,version,dist,deprecated}=await json(registry+tag,request);
  if (name!=="three" || (tag!=="latest" && tag!==version) || typeof version!=="string" ||
      !/^0\.[1-9]\d{0,8}\.(0|[1-9]\d{0,8})$/.test(version) ||
      dist?.tarball!==registry+"-/three-"+version+".tgz" ||
      typeof dist.integrity!=="string" || !/^sha512-[A-Za-z0-9+/]{86}==$/.test(dist.integrity))
    throw Error("Unexpected Three.js registry metadata for "+tag);
  return {version,sha512:dist.integrity.slice(7),deprecated:!!deprecated};
}
async function notices(version,request) {
  const url="https://api.github.com/advisories?ecosystem=npm&affects=three%40"+version+"&type=";
  const lists=await Promise.all(["reviewed","malware"].map(type=>json(url+type,request)));
  if (lists.some(list=>!Array.isArray(list) || list.some(row=>!/^GHSA-[a-z0-9-]{14}$/.test(row?.ghsa_id))))
    throw Error("Unexpected GitHub advisory response for three@"+version);
  return lists.flat().map(row=>row.ghsa_id);
}
async function inspect(version,expected,request) {
  const pin=await metadata(version,request);
  if (pin.sha512!==expected) throw Error("Three.js archive integrity changed for "+version);
  const alerts=await notices(version,request);
  if (pin.deprecated) alerts.push("deprecated on npm");
  return alerts;
}

// Refuse an affected or unverifiable pin before staging a new hosted release.
export async function requireThreeClear(request=fetch) {
  const alerts=await inspect(defaultThree,threeSHA512,request);
  if (alerts.length) throw Error("Blocked three@"+defaultThree+" — "+alerts.join(", "));
}

function patch({version,sha512}) {
  const file="experiments/player-sdk/versions.mjs";
  const lines=readFileSync(new URL("versions.mjs",import.meta.url),"utf8").split("\n");
  const next=sdkVersion.replace(/\d+$/,n=>Number(n)+1);
  const hunk=(...changes)=>{
    const declarations=column=>changes.map(row=>'export const '+row[0]+' = "'+row[column]+'";');
    const before=declarations(1), index=lines.indexOf(before[0]);
    if (index<2 || before.some((line,i)=>lines[index+i]!==line)) throw Error("Review changed pin format");
    const span=(index-1)+","+(before.length+4);
    return ["@@ -"+span+" +"+span+" @@"," "+lines[index-2]," "+lines[index-1],
      ...before.map(s=>"-"+s),...declarations(2).map(s=>"+"+s),
      " "+lines[index+before.length]," "+lines[index+before.length+1]];
  };
  return ["--- a/"+file,"+++ b/"+file,...hunk(["sdkVersion",sdkVersion,next]),
    ...hunk(["defaultThree",defaultThree,version],["threeSHA512",threeSHA512,sha512]),""].join("\n");
}

export async function monitorThree(request=fetch,dir) {
  const alerts=await inspect(defaultThree,threeSHA512,request);
  const report={pinned:defaultThree,alerts};
  try {
    const latest=await metadata("latest",request);
    report.latest=latest.version;
    if (compareSDK(latest.version,defaultThree)<0 || (latest.version===defaultThree && latest.sha512!==threeSHA512))
      throw Error("Unexpected change to npm latest");
    if (latest.version!==defaultThree) {
      report.candidateAlerts=await inspect(latest.version,latest.sha512,request);
      if (!report.candidateAlerts.length && dir) {
        mkdirSync(dir,{recursive:true});
        report.patch=resolve(dir,"three-"+defaultThree+"-to-"+latest.version+".patch");
        const diff=patch(latest);
        try { writeFileSync(report.patch,diff,{flag:"wx"}); }
        catch (error) {
          if (error.code!=="EEXIST" || readFileSync(report.patch,"utf8")!==diff) throw error;
        }
      }
    }
    return report;
  } catch (error) {
    throw Error(["three@"+defaultThree,...alerts,error.message].join(" — "));
  }
}

if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const dir=fileURLToPath(new URL("../../untracked/three-updates/",import.meta.url));
  const report=await monitorThree(fetch,process.argv.includes("--prepare") ? dir : undefined);
  console.log(JSON.stringify(report,null,2));
  if (report.alerts.length || report.candidateAlerts?.length) process.exitCode=1;
}
