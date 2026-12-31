// Portable owner-side packager. The starter copies this one file to the
// builder repo. It reads only declared files and never executes the game.
// The receiving operator always applies its own SDK and manifest checks.
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { Script } from "node:vm";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

export const assetName=name=>/^[a-zA-Z0-9_][-a-zA-Z0-9_.]*\.[a-z0-9]+$/.test(name) &&
  !["game.js","body.html","land.json","style.css","assets.json"].includes(name);
// Only regular files in this directory. Asset names are single components.
// Fetching source material belongs to the builder, never the OBL installer.
export function readSource(dir,validateLand) {
  if (!lstatSync(dir).isDirectory()) throw new Error("Expected a land directory");
  function read(name,max,encoding="utf8") {
    const file=resolve(dir,name), stat=lstatSync(file);
    if (!stat.isFile() || !stat.size || stat.size>max) throw new Error("Invalid land file: "+file);
    return readFileSync(file,encoding);
  }
  return parseSource(read,existsSync(resolve(dir,"assets.json")),validateLand);
}

// Local folders and GitHub release assets share one validation boundary.
export function parseSource(read,withAssets,validateLand) {
  const manifest=validateLand(JSON.parse(read("land.json",4096))), assets=[];
  if (withAssets) {
    const list=JSON.parse(read("assets.json",32*1024));
    if (!list || typeof list!=="object" || Array.isArray(list)) throw new Error("Invalid assets.json");
    let left=128*1024*1024;
    for (const [name,digest] of Object.entries(list)) {
      if (!assetName(name)) throw new Error("Invalid asset name");
      const bytes=read(name,left,null);
      left-=bytes.length;
      if (createHash("sha256").update(bytes).digest("hex")!==digest) throw new Error("Changed land asset: "+name);
      assets.push({name,bytes});
    }
  }
  return {manifest,assets,body:read("body.html",1024*1024),style:read("style.css",256*1024),script:read("game.js",16*1024*1024)};
}

export const assetFile="obl-land.json.gz";
export const maxDownload=160*1024*1024;
export const digest=bytes=>createHash("sha256").update(bytes).digest("hex");
export const commitId=value=>typeof value==="string" && /^[a-f0-9]{40}$/.test(value);

export function packSource(dir,commit,validateLand) {
  if (!commitId(commit)) throw new Error("Supply the full source commit SHA");
  const {manifest,body,script,style,assets}=readSource(dir,validateLand);
  new Script(script,{filename:resolve(dir,"game.js")});
  const files={"land.json":JSON.stringify(manifest),"body.html":body,"game.js":script,"style.css":style};
  const hashes=Object.create(null);
  for (const {name,bytes} of assets) {
    hashes[name]=digest(bytes);
    files[name]=bytes.toString("base64");
  }
  files["assets.json"]=JSON.stringify(hashes);
  const data=gzipSync(JSON.stringify({format:1,commit,files}));
  if (data.length>maxDownload) throw new Error("Land release exceeds the download limit");
  return data;
}

if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const [commit,repository]=process.argv.slice(2);
  if (!lstatSync("ooga").isDirectory()) throw Error("Expected the project's ooga directory");
  const bytes=packSource("ooga/connected",commit,manifest=>{
    if (manifest?.protocol!==1 || !repository || manifest.repository!==repository)
      throw Error("Check the protocol and repository in land.json");
    return manifest;
  });
  writeFileSync(assetFile,bytes,{flag:"wx"});
  console.log(assetFile,bytes.length,"bytes",digest(bytes));
}
