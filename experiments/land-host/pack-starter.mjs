// Only the operator builds the runtime. Stage an explicit file list outside the checkout.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { aimMarkup, aimStyles, controls, equipmentMarkup, starterAssets } from "../player-sdk/installer-assets.mjs";
import { requireThreeClear } from "../player-sdk/three-maintenance.mjs";
import { defaultThree, sdkVersion } from "../player-sdk/versions.mjs";

const root=fileURLToPath(new URL("../../",import.meta.url));
const out=join(root,"untracked/land-starter/dist");
const name="create-obl-land", bin="experiments/land-host/starter.mjs";
const sdk="experiments/player-sdk/";
const files=[
  "LICENSE",bin,"experiments/land-host/starter-host.html","experiments/land-host/starter-host.js",
  "experiments/land-host/starter-host.css","experiments/land-host/starter/README.md",
  "experiments/land-host/starter/game.js","experiments/land-host/starter/body.html","experiments/land-host/starter/style.css",
  sdk+"release.mjs",sdk+"versions.mjs",sdk+"land-server.mjs",sdk+"character-versions.mjs",
  "worker/src/land-wire.js","worker/src/land-combat.js","src/js/duel-rules.js"
];
const sha256=bytes=>createHash("sha256").update(bytes).digest("hex");

function stagePackage(dir) {
  const expected=new Set();
  function target(file) {
    expected.add(file);
    const path=join(dir,file);
    mkdirSync(dirname(path),{recursive:true});
    return path;
  }
  for (const file of files) copyFileSync(join(root,file),target(file));
  copyFileSync(join(root,sdk,"packed-assets.mjs"),target(sdk+"installer-assets.mjs"));
  chmodSync(join(dir,bin),0o755);
  const {three,adapters,member}=starterAssets();
  const hashes={};
  function runtime(file,script) {
    hashes[file]=sha256(script);
    writeFileSync(target(sdk+"prebuilt/"+file),script);
  }
  runtime("three.js",three);
  for (const [version,script] of adapters) runtime("adapter-"+version+".js",script);
  writeFileSync(target(sdk+"prebuilt/assets.json"),JSON.stringify({
    sdk:sdkVersion,three:defaultThree,hashes,controls:controls(),aimMarkup:aimMarkup(),
    aimStyles:aimStyles(),equipmentMarkup:equipmentMarkup()
  }));
  writeFileSync(target("THREE-LICENSE.txt"),member("LICENSE"));
  writeFileSync(target("package.json"),JSON.stringify({
    name,version:sdkVersion,private:true,type:"module",license:"SEE LICENSE IN LICENSE",
    description:"Create and preview an unofficial OBL land offline",bin:{[name]:bin},engines:{node:">=22"}
  },null,2)+"\n");
  writeFileSync(target("README.md"),"# Create an OBL land\n\n"+
    "Use Node 22 or later with npm. Run this in the folder containing the archive.\n\n"+
    "    npx --offline --yes ./"+name+"-"+sdkVersion+".tgz sunspire\n\n"+
    "Open the printed URL to play as Guest. Edit sunspire/ooga/connected/game.js and refresh. "+
    "Ctrl+C stops the preview. Repeat the command to reopen your land.\n\n"+
    "Includes SDK "+sdkVersion+" and Three.js "+defaultThree+". See LICENSE and THREE-LICENSE.txt.\n");
  return expected;
}

await requireThreeClear();
mkdirSync(out,{recursive:true});
const stage=mkdtempSync(join(tmpdir(),"obl-pack-"));
try {
  const expected=stagePackage(stage);
  const [packed]=JSON.parse(execFileSync("npm",["pack","--offline","--ignore-scripts","--json"],{cwd:stage,encoding:"utf8"}));
  if (packed.filename!==name+"-"+sdkVersion+".tgz" ||
      packed.files.some(({path})=>!expected.delete(path)) || expected.size)
    throw Error("Review unexpected starter archive contents.");
  const bytes=readFileSync(join(stage,packed.filename));
  const file=join(out,packed.filename);
  writeFileSync(file,bytes);
  writeFileSync(file+".sha256",sha256(bytes)+"  "+packed.filename+"\n");
  console.log(file+"\n"+bytes.length+" bytes, SDK "+sdkVersion+", Three.js "+defaultThree+"\nSHA-256 "+sha256(bytes));
} finally { rmSync(stage,{recursive:true,force:true}); }
