// Stable SDK releases. Protocol 1 packages published before ranges support 1.x.
import { landCombat } from "../../worker/src/land-combat.js";
export const sdkVersion = "1.1.0";
// Unpinned lands keep the island's normal primary. Pins are requirements.
export const primaryCombat = 1;
export function requireCombat(pin,revision=primaryCombat) {
  if (pin!==undefined && pin!==revision) throw Error("Needs primary combat "+pin+" (candidate "+revision+")");
  return landCombat(revision).version;
}
export function selectCombat(builder,operator) {
  return requireCombat(builder,operator===undefined ? (builder===undefined ? primaryCombat : builder) : operator);
}
export function adapterFile(revision) {
  return revision===primaryCombat ? "ooga-three-1.mjs" : "ooga-three-1-combat-"+landCombat(revision).version+".mjs";
}
const legacy = Object.freeze({min:"1.0.0",before:"2.0.0"});
export function compareSDK(a,b) {
  const valid=v=>typeof v==="string" && /^(0|[1-9]\d{0,8})(\.(0|[1-9]\d{0,8})){2}$/.test(v);
  if (!valid(a) || !valid(b)) throw Error("Expected a stable SDK version x.y.z");
  const x=a.split("."), y=b.split(".");
  return x[0]-y[0] || x[1]-y[1] || x[2]-y[2];
}
export function sdkRange(range=legacy) {
  if (!range || Object.keys(range).length!==2 || compareSDK(range.min,range.before)>=0)
    throw Error("Expected an SDK minimum and exclusive upper bound");
  return range;
}
export function requireSDK(range,version=sdkVersion) {
  const {min,before}=sdkRange(range);
  if (compareSDK(version,min)<0 || compareSDK(version,before)>=0)
    throw Error("Needs SDK >= "+min+" and < "+before+" (candidate "+version+")");
}

// The installer selects a reviewed archive. A land can never name a URL or an npm range.
export const defaultThree = "0.180.0";
export const archives = Object.freeze({
  "0.180.0":"o+qycAMZrh+TsE01GqWUxUIKR1AL0S8pq7zDkYOQw8GqfX8b8VoCKYUoHbhiX5j+7hr8XsuHDVU6+gkQJQKg9w==",
  "0.188.0":"GaivmqgAanchd5Jcw3qV2BY6HwWjkJsYDIuG7MHFNAiVFqrJJjgUtZR+wfCNNIfoWb7pFGcI5nywzfeyvCamYg=="
});
export function checkVersion(version) {
  if (typeof version!=="string" || !Object.hasOwn(archives,version))
    throw new Error("Unsupported Three.js version. Choose "+Object.keys(archives).join(" or ")+".");
  return version;
}
