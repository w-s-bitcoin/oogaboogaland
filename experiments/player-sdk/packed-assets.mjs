// Installed as installer-assets.mjs in the offline starter. No checkout or package fetches.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { landCombatProfiles } from "../../worker/src/land-combat.js";
import { defaultThree, sdkVersion } from "./versions.mjs";

const read=file=>readFileSync(new URL("./prebuilt/"+file,import.meta.url),"utf8");
const data=JSON.parse(read("assets.json"));
if (data.sdk!==sdkVersion || data.three!==defaultThree) throw Error("Mismatched starter runtime versions.");

export const packaged=true;
export const controls=()=>data.controls;
export const aimMarkup=()=>data.aimMarkup;
export const aimStyles=()=>data.aimStyles;
export const equipmentMarkup=()=>data.equipmentMarkup;

function verified(file) {
  const script=read(file);
  if (createHash("sha256").update(script).digest("hex")!==data.hashes[file])
    throw Error("Damaged starter runtime "+file+". Get a fresh copy of the starter.");
  return script;
}

export function starterAssets() {
  const adapters=new Map();
  for (const {version} of landCombatProfiles) adapters.set(version,verified("adapter-"+version+".js"));
  return {three:verified("three.js"),adapters};
}
