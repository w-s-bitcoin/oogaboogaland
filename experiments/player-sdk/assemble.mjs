// Build the client from the fork's own engine in its native script order, with no director,
// network, auth, account, world feed, saves or other players. The host supplies the terrain.
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
export const modules = [
  "math", "scene", "lifehash", "icon-renderer", "models", "character-fits", "hero-body", "body-frame-v2", "sign-glyphs", "hub-models",
  "contributor-identities", "characters", "character-baked", "character-loads", "character-wardrobe", "character-live", "weapon-targets", "interact",
  "gamepad", "controls", "cursor", "pet-control", "pilot", "zone-map", "reptile-gait", "python-pet", "apple-legs", "bitcoin-smoke", "character-power", "crew"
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
export function assemble() {
  // These are the hub's own literal camera settings. Fail on a changed declaration.
  const hub = source("scene-hub");
  const settings = ["FOLLOW", "CLOSE_VIEW", "PITCH_MIN"].map(name => {
    const line = hub.split("\n").find(s => s.startsWith("  const " + name + " = "));
    if (!line || !line.endsWith(";")) throw new Error("Review hub camera settings for " + name);
    return line;
  });
  return [
    "function createOogaSDK(THREE, host) {", '"use strict"; host ||= globalThis;',
    read("host.js"), ...modules.map(source), ...settings, equipmentSource(), read("player.js"), read("three.js"), "return sdk;","}"
  ].join("\n");
}
