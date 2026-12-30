// Build the client from the fork's own engine in its native script order, with no director,
// network, auth, account, world feed or saves. The host supplies the terrain.
import { readFileSync } from "node:fs";
import { writeCharacters } from "../../scripts/characters.mjs";
import { archives, sdkVersion, primaryCombat } from "./versions.mjs";
import { landCombat } from "../../worker/src/land-combat.js";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
// Share the same resolver across classic scripts and the standalone module.
export const versionSource = read("character-versions.mjs").replaceAll("export ","");
export const modules = [
  "math", "scene", "lifehash", "icon-renderer", "models", "reptile-pets", "character-fits", "hero-body", "body-frame-v2", "sign-glyphs", "hub-models",
  "ooga-sculpt", "ooga-rig", "contributor-identities", "characters", "character-baked", "character-loads",
  "equipment-hats", "equipment-hats.gen", "character-equipment", "equipment-hat-data.gen",
  "equipment-wardrobe", "equipment-wardrobe.gen", "character-wardrobe", "equipment-wardrobe-data.gen",
  "character-movements", "character-live", "weapon-targets", "interact",
  "gamepad", "controls", "cursor", "pet-presence", "pet-control", "pilot", "zone-map", "reptile-gait", "python-pet", "apple-legs", "bitcoin-smoke", "character-aura", "character-power", "crew"
];
export const source = name => read("../../src/js/" + name + ".js");
// Reuse the HUD's actual equipment widgets and input handling without mounting the island panels.
// These classic scripts don't export the individual closures yet. Reject missing or ambiguous boundaries.
function section(text, start, end) {
  const at = text.indexOf(start), stop = text.indexOf(end,at+start.length);
  if (at<0 || at!==text.lastIndexOf(start) || stop<0) throw new Error("Review SDK extraction at "+start);
  return text.slice(at,stop);
}
export function aimMarkup() {
  const page = read("../../src/index.html");
  return ["carry-cursor","weapon-reticle"].map(name => {
    const start = '<div id="'+name+'"';
    return section(page,start,"</div>")+"</div>";
  }).join("\n");
}
export function aimStyles() {
  const css = read("../../src/style.css");
  return section(css,".carry-cursor-active #scene,","#overlay {").replaceAll("#scene","#view") +
    section(css,".weapon-reticle {",".account-top[hidden]");
}
export function equipmentMarkup() {
  const page = read("../../src/index.html");
  return ["view","jetpack","weapon","magazine","attack"].map(name => {
    const button = page.match(new RegExp('<button [^>]*id="'+name+'-hud"[^>]*>[\\s\\S]*?</button>'));
    if (!button) throw new Error("Missing "+name+" button");
    return button[0];
  }).join("\n");
}
function equipmentSource() {
  const hud = source("hud");
  return read("equipment.js").replace("/* HUD */",()=>[
    section(hud,"  const ICON_PX = ","  const renderIcon = "),
    section(hud,"  const renderPrimaryIcon = ","  const { copyPortraitNode"),
    section(hud,"    let weaponPointer = ","    const setGorilla = "),
    section(hud,"    const weaponPointerEvent = ","    // The face opens")
  ].join("\n"));
}
// Keep the reviewed builders separate from the single visitor's registry. A matching
// source lets OBL refit clothing. Imported JSON can never supply a builder.
function builders(guest) {
  writeCharacters();
  const cast = source("characters.gen").split("// ---- characters-baked/")[0];
  return [
    "const builders = (window => {", source("characters"), cast,
    guest ? "window.BL.characters.add("+JSON.stringify(guest)+");" : "",
    "return window.BL.characters; })({BL:{...BL}});"
  ].join("\n");
}
// The world has no 2D overlay. Mount just the native particle pool and its simulation.
function particles() {
  const fx = source("fx");
  return [
    "function particles(root,camera) {",
    "  const {createNode,addChild,removeChild}=BL.scene, models=BL.models, particleReserve=0;",
    section(fx,"  const POOL_KEEP = ","  const SCREEN = "),
    section(fx,"    const particles = [];","    const puff = "),
    section(fx,"    const trimPool = ","    // A parked scene"),
    "return {camera,spawnParticle,burst,update:stepParticles,clearParticles,confetti:CONFETTI}; }"
  ].join("\n");
}
// The hub's static pile layout and camera detail selection. Leave delivery
// slots, donations, inventory and the crew's responses in the hub.
function pileLayout() {
  const pile=source("pile");
  return [
    "const pileLayout=(()=>{",
    "  const {models}=BL, {mat4,lerp}=BL.math, {createNode}=BL.scene;",
    section(pile,"  const BANANA_SCALE = ","    addChild(root, core, shell);"),
    section(pile,"    let footprint = ","    const delivery = "),
    section(pile,"    const restSlot = ","    const chooseLanding = "),
    section(pile,"    const updateDetail = ","    const update = "),
    "    reflow(world.level);",
    "    return {core,shell,footprint,updateDetail,shellGeometry,distantShellGeometry};",
    "  };",
    "  return level=>{",
    '    if (!Number.isSafeInteger(level) || level<1 || level>MAX_BANANAS) throw new RangeError("Invalid banana pile level");',
    '    const camera={position:new THREE.Vector3()};',
    '    return {...create({world:{level},renderer:{kind:"webgl2"},camera}),eye:camera.position};',
    "  };",
    "})();"
  ].join("\n");
}
// Reuse the publication limits and name checks for a local Studio book.
function outfits() {
  const source = read("../../worker/src/repository-outfits.js");
  return [
    "const parseOutfits = (equipmentCommand => {",
    source.slice(source.indexOf("export const OUTFITS_PATH")).replaceAll("export const ","const "),
    "return parseOutfits; })(({revision,...look})=>checkEquipment(look));"
  ].join("\n");
}
// Keep the island untouched. A change to the native timing declaration must
// be reconciled explicitly before shipping a new adapter for a pinned land.
function crewSource(revision) {
  const code=source("crew");
  const declaration=p=>"const MELEE_WIND = "+p.wind/1000+", MELEE_STRIKE = "+p.strike/1000+", MELEE_RECOVER = "+p.recover/1000+";";
  const timing=p=>declaration(p)+"\n  const PRIMARY_COMBO = "+!!p.combo+";";
  const native=timing(landCombat(primaryCombat)), at=code.indexOf(native);
  if (at<0 || at!==code.lastIndexOf(native)) throw Error("Review the island's primary combat timing");
  return code.replace(native,timing(landCombat(revision)));
}

export function assemble(guest,revision=primaryCombat) {
  // These are the hub's own literal camera settings. Fail on a changed declaration.
  const hub = source("scene-hub");
  const settings = ["FOLLOW", "CLOSE_VIEW", "PITCH_MIN"].map(name => {
    const line = hub.split("\n").find(s => s.startsWith("  const " + name + " = "));
    if (!line || !line.endsWith(";")) throw new Error("Review hub camera settings for " + name);
    return line;
  });
  return [
    "const oogaSDKVersion="+JSON.stringify(sdkVersion)+";",
    "const oogaPrimaryCombat="+revision+";",
    versionSource, "function createOogaSDK(THREE, host) {", '"use strict"; host ||= globalThis;',
    "if (!"+JSON.stringify(Object.keys(archives).map(v=>v.split(".")[1]))+".includes(THREE?.REVISION)) "+
      'throw new Error("Unsupported Three.js revision. Use '+Object.keys(archives).join(" or ")+' with one shared instance.");',
    read("host.js"), ...modules.map(name => (name==="crew" ? crewSource(revision) : source(name)).replaceAll("globalThis.BL","window.BL")),
    // The land has its own nameplates. Skip measuring the island's HUD font.
    "(function(getComputedStyle){",source("remote-players"),"})();",
    builders(guest), particles(), pileLayout(), ...settings, equipmentSource(),
    // Reuse the hub's Mempool pose, draught and entry spray. Lands supply
    // their own bed and water surface in place of the Rainforest's bowl.
    read("swimming.js").replace("/* MEMPOOL */",()=>[
      section(hub,"  const WATER_SPRAY = ","  const FIRE_VIEW = "),
      section(hub,"  const OOGA_DRAUGHT = ","  const waterSupportAt = ")
    ].join("\n")),
    section(source("character-live"),"  const revision = (own, data, digest) => {","  // The registry back"),
    read("appearance.js"), outfits(), read("land-actions.js"), read("remote.js"), read("player.js"), read("three.js"), "return sdk;","}"
  ].join("\n");
}
