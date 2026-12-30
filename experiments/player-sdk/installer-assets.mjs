// In a checkout use current sources. The standalone starter ships prebuilt assets instead.
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { writeAdapters } from "./build.mjs";
import { loadThree } from "./runtime.mjs";
export { controls } from "./build.mjs";
export { aimMarkup, aimStyles, equipmentMarkup } from "./assemble.mjs";

export const packaged=false;
export function starterAssets() {
  const cache=fileURLToPath(new URL("../../untracked/land-starter/",import.meta.url));
  mkdirSync(cache,{recursive:true});
  const {script:three,member}=loadThree(cache);
  return {three,adapters:writeAdapters(cache),member};
}
