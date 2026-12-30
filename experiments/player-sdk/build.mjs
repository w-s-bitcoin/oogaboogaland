// Emit the adapter for a land which already provides Three.js. No demo assets required.
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assemble, aimMarkup, aimStyles } from "./assemble.mjs";
import { landCombatProfiles } from "../../worker/src/land-combat.js";
import { adapterFile, primaryCombat } from "./versions.mjs";

const read=file=>readFileSync(new URL(file,import.meta.url),"utf8");
export function controls() {
  return {html:read("controls.html").replace("<!-- AIM -->",aimMarkup),css:read("controls.css")};
}

export function writeAdapters(out,guest) {
  mkdirSync(out,{recursive:true});
  const wire=read("../../worker/src/land-wire.js").replaceAll("export ","");
  const adapters=new Map(), common=[read("crossing.js"),wire,read("broadcast.js"),read("visitor.js"),read("game.js")].join("\n");
  const markup=controls();
  writeFileSync(resolve(out,"ooga-controls.html"),markup.html);
  writeFileSync(resolve(out,"ooga-controls.css"),markup.css+"\n"+aimStyles());
  for (const {version} of landCombatProfiles) {
    const sdk=assemble(guest,version)+"\n"+common;
    writeFileSync(resolve(out,adapterFile(version)),sdk+
      "\nexport { oogaSDKVersion, oogaPrimaryCombat, characterVersions, createOogaSDK, connectOogaLand, attachOogaGame, watchOoga, oogaView, adoptOogaView };\n");
    adapters.set(version,sdk);
  }
  return adapters;
}
export function writeSDK(out,guest) {
  return writeAdapters(out,guest).get(primaryCombat);
}

if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const out=fileURLToPath(new URL("../../untracked/player-sdk",import.meta.url));
  writeSDK(out);
  console.log(out);
}
