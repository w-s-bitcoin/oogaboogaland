// Install reviewed local source without importing it in Node or running it in OBL.
// A hosted release pins the chamber origin and runs on its own site.
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { Script } from "node:vm";
import { controls } from "./build.mjs";
import { validLandArena } from "../../worker/src/land-wire.js";
import { characterVersions } from "./character-versions.mjs";
import { checkVersion, defaultThree, sdkRange, requireSDK, selectCombat } from "./versions.mjs";
import { aimMarkup, aimStyles, equipmentMarkup } from "./assemble.mjs";
import { landOrigin } from "./land-server.mjs";

const hash=text=>"'sha256-"+createHash("sha256").update(text).digest("base64")+"'";
const encode=text=>Buffer.from(text).toString("base64");
const assetName=name=>/^[a-zA-Z0-9_][-a-zA-Z0-9_.]*\.[a-z0-9]+$/.test(name) &&
  !["game.js","body.html","land.json","style.css","assets.json"].includes(name);
const slug=value=>typeof value==="string" && value.length<=48 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
const text=(s,max)=>typeof s==="string" && s && s===s.trim() && s.length<=max && !/[\u0000-\u001f\u007f]/.test(s);
export function validateLand(row) {
  const versioned=row && Object.hasOwn(row,"three"), named=row && Object.hasOwn(row,"slug");
  const bodies=row && Object.hasOwn(row,"bodies"), multiplayer=row && Object.hasOwn(row,"multiplayer");
  const arena=row && Object.hasOwn(row,"duelArena"), voice=row && Object.hasOwn(row,"proximityVoice");
  const sdk=row && Object.hasOwn(row,"sdk"), combat=row && Object.hasOwn(row,"primaryCombat");
  const broadcast=row && Object.hasOwn(row,"gameplayBroadcast");
  if (!row || Object.keys(row).length!==5+Number(versioned)+Number(named)+Number(bodies)+Number(multiplayer)+Number(arena)+Number(voice)+Number(sdk)+Number(combat)+Number(broadcast) ||
      (broadcast && (row.multiplayer!==true || row.gameplayBroadcast!==true)) ||
      (combat && (!Number.isSafeInteger(row.primaryCombat) || row.primaryCombat<1)) ||
      (voice && (row.multiplayer!==true || row.proximityVoice!==true)) ||
      (arena && (row.multiplayer!==true || !validLandArena(row.duelArena))) ||
      (multiplayer && typeof row.multiplayer!=="boolean") || row.protocol!==1 ||
      !slug(row.id) || row.id.startsWith("world-") || (named && !slug(row.slug)) ||
      !text(row.name,64) || !text(row.description,240) ||
      !text(row.repository,140) || !/^[a-z0-9][a-z0-9-]*\/[a-z0-9][a-z0-9._-]*$/i.test(row.repository))
    throw new Error("Invalid land.json. Expected protocol 1, id, name, description and repository, with optional slug, sdk, primaryCombat, three, bodies, multiplayer, gameplayBroadcast, proximityVoice and duelArena.");
  if (sdk) sdkRange(row.sdk);
  if (versioned) checkVersion(row.three);
  if (bodies) characterVersions.declare(row.bodies);
  return row;
}

// Only regular files in this directory. Asset names are single components.
// Fetching source material belongs to the builder, never the OBL installer.
export function readLand(dir) {
  if (!lstatSync(dir).isDirectory()) throw new Error("Expected a land directory");
  function read(name,max,encoding="utf8") {
    const file=resolve(dir,name), stat=lstatSync(file);
    if (!stat.isFile() || !stat.size || stat.size>max) throw new Error("Invalid land file: "+file);
    return readFileSync(file,encoding);
  }
  return parseLand(read,existsSync(resolve(dir,"assets.json")));
}

// Local folders and GitHub release assets share one validation boundary.
export function parseLand(read,withAssets) {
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

// This is the only code that runs on direct navigation. Never parse builder
// markup or install the game on the host origin, even if someone opens its URL.
const launch=`(() => {
  if (window.parent===window || window.origin!=="null" || location.origin==="null") return;
  const take=id=>{
    const node=document.getElementById(id), value=node.textContent;
    node.remove();
    const bytes=Uint8Array.fromBase64 ? Uint8Array.fromBase64(value) : Uint8Array.from(atob(value),c=>c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  };
  const css=take("land-css"), markup=take("land-body"), code=take("land-code");
  const style=document.createElement("style");
  style.textContent=css;
  document.head.append(style);
  const root=document.getElementById("land-root");
  root.innerHTML=markup;
  const script=document.createElement("script");
  script.textContent=code;
  document.body.append(script);
})();`;

export function installLands(out,lands,runtime,sites=null,operatorCombat) {
  if (!lands.length || lands.length>64) throw new Error("Install between 1 and 64 lands");
  const ids=new Set(), slugs=new Set();
  for (const {manifest} of lands) {
    const {id,slug=id}=validateLand(manifest);
    requireSDK(manifest.sdk);
    selectCombat(manifest.primaryCombat,operatorCombat);
    if (ids.has(id)) throw new Error("Duplicate land: "+id);
    if (slugs.has(slug)) throw new Error("Duplicate land slug: "+slug);
    ids.add(id);
    slugs.add(slug);
  }
  return lands.map(({manifest,style,body,script,assets=[]})=>{
    const {id}=manifest;
    const origin=sites && landOrigin(sites,id);
    const defaults=body.includes("<!-- OOGA -->") ? controls() : null;
    const css="body{margin:0;overflow:hidden}#land-root{contain:layout size;container-type:size}\n"+
      style+"\n"+(defaults?.css || "")+"\n"+aimStyles();
    const primaryCombat=selectCombat(manifest.primaryCombat,operatorCombat);
    const three=checkVersion(manifest.three ?? defaultThree);
    const code=runtime(three,primaryCombat)+"\n;\n"+script;
    // Parse only. No package install, imports, build hooks or evaluation.
    new Script(code,{filename:id+"/game.js"});
    const markup=defaults ? body.replace("<!-- OOGA -->",()=>defaults.html) :
      body.replace("<!-- AIM -->",aimMarkup).replace("<!-- EQUIPMENT -->",equipmentMarkup);
    const data=(name,value)=>'<script type="application/octet-stream" id="'+name+'">'+value+'</script>';
    const files=assets.map(({name,bytes})=>{
      if (!assetName(name)) throw new Error("Invalid asset name");
      return data(name,encode(bytes));
    });
    const policy="default-src 'none'; script-src "+hash(launch)+" "+hash(code)+"; style-src "+hash(css)+
      "; img-src data:; connect-src 'none'; worker-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
    const html=['<!doctype html><html lang="en"><head><meta charset="utf-8">',
      ...(sites ? ['<meta id="ooga-parent" name="ooga-parent" content="'+sites.chamber+'">'] : []),
      '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">',
      '<meta http-equiv="Content-Security-Policy" content="'+policy+'">',
      '<title>Independent land</title><link rel="icon" href="data:,"></head><body>',
      '<div id="land-root">Open this land through the ₿IFRÖST Map.</div>',
      ...files,data("land-css",encode(css)),data("land-body",encode(markup)),data("land-code",encode(code)),
      '<script>'+launch+'</script></body></html>'].join("\n");
    const file="land-"+id+"-"+createHash("sha256").update(html).digest("hex")+".html";
    writeFileSync(resolve(out,file),html);
    return sites ? {...manifest,three,primaryCombat,file,origin} : {...manifest,three,primaryCombat,file};
  });
}
