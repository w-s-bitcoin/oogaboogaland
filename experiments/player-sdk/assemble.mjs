// Build the client from the fork's own engine in its native script order, with no director,
// network, auth, account, world feed, saves or other players. The host supplies the terrain.
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
export const modules = [
  "math", "scene", "models", "hero-body", "body-frame-v2", "sign-glyphs", "hub-models",
  "contributor-identities", "characters", "character-baked", "character-loads", "character-wardrobe", "character-live", "weapon-targets", "interact",
  "gamepad", "controls", "cursor", "pet-control", "pilot", "zone-map", "reptile-gait", "python-pet", "apple-legs", "crew"
];
export const source = name => read("../../src/js/" + name + ".js");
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
    read("host.js"), ...modules.map(source), ...settings, read("player.js"), read("three.js"), "return sdk;","}"
  ].join("\n");
}
