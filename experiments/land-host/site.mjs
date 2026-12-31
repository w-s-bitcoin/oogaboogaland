// Optional island build. The chamber owns the player UI. Only an immutable
// frame URL crosses into its CSP, never a builder's JavaScript or styles.
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pack } from "../../scripts/distribution-minify.mjs";
import { landPlayer, playerPolicy, releaseDigest } from "../../worker/src/land-binding.js";
import { landCombat } from "../../worker/src/land-combat.js";
import { staging } from "../../worker/src/land/release.js";
import { landMaxSeats, validLandArena } from "../../worker/src/land-wire.js";
import { landHandler } from "../player-sdk/land-server.mjs";
import { validateLand } from "../player-sdk/release.mjs";
import { directoryParts, directoryRoutes } from "./directory.mjs";

const json = file => JSON.parse(readFileSync(file, "utf8"));
const hash = text => createHash("sha256").update(text).digest("hex");

export function sitePlayers(target) {
  const games = join(target, "games");
  const { sites, releases } = json(join(games, "releases.json"));
  const { chamber, releases: rows } = json(join(target, "catalog.json"));
  if (chamber !== sites.chamber || chamber === staging.parent || !Array.isArray(rows) ||
      !rows.length || rows.length > 64 || rows.length !== releases.length)
    throw Error("Expected a reviewed island catalog outside the invitation pilot");
  const ids = new Set(), paths = new Set();
  const players = rows.map(row => {
    const { id, slug = id, name, description, repository, bodies, primaryCombat, origin, file } = row;
    validateLand({ protocol: 1, id, slug, name, description, repository, primaryCombat, ...(bodies && { bodies }) });
    landCombat(primaryCombat);
    const game = releases.find(r => r.id === id);
    if (ids.has(id) || paths.has(slug) || !releaseDigest(row) || game?.file !== file || game.origin !== origin ||
        !/^[a-f0-9]{40}$/.test(row.commit) || !/^[a-f0-9]{64}$/.test(row.reviewId) ||
        ((id === "breakwater" || slug === "breakwater") && !chamber.startsWith("http://127.0.0.1:")))
      throw Error("Invalid, reserved or unmatched island release for " + id);
    if (row.managed !== true || row.roomURL || ["rooms", "voice", "shell", "stream"].some(k =>
        k in row && typeof row[k] !== "boolean") || (row.rooms && row.roster !== landMaxSeats) ||
        (row.duels && !validLandArena(row.duels)) || ((row.duels || row.voice || row.stream) && !row.rooms) ||
        (row.stream && !row.shell)) throw Error("Invalid managed player grants for " + id);
    // Use the frame server's origin, Three.js and byte checks one game at a time.
    landHandler(games, { sites, releases: [game] });
    ids.add(id);
    paths.add(slug);
    return { ...landPlayer(row), policy: hash(playerPolicy(row)) };
  });
  return { chamber, players };
}

export function stagePlayers(target, out, html) {
  const marker = "worker-src 'self';";
  if (html.split(marker).length !== 2 || html.includes("frame-src ")) throw Error("Unexpected island frame policy");
  const { chamber, players } = sitePlayers(target);
  const frames = players.map(r => r.origin + "/" + r.file).join(" ");
  const voice = players.some(r => r.voice);
  const { code, css, fixture } = directoryParts(players, { voice, island: true });
  const sheet = pack(css, "css"), name = "land-players-" + hash(sheet).slice(0, 16) + ".css";
  mkdirSync(join(out, "css"), { recursive: true });
  writeFileSync(join(out, "css", name), sheet);
  if (voice) copyFileSync(new URL("../player-sdk/land-voice.js", import.meta.url), join(out, "land-voice.js"));
  directoryRoutes(out, players, "/bifrost");
  // Inside the deferred chamber bundle, after the directory registry. Only
  // trusted templates and base64 data enter the document. The normal island
  // router owns startup, account lookup and the rest of the page.
  const script = `
;(() => {
  "use strict";
  if (location.origin !== ${JSON.stringify(chamber)} || window.BL.landHost) return;
  const landStart = location.pathname === "/bifrost" ? location.hash.slice(1) : "";
  const sheet = document.createElement("link");
  sheet.rel = "stylesheet";
  sheet.href = "/css/${name}";
  document.head.append(sheet);
  document.body.insertAdjacentHTML("beforeend", ${JSON.stringify(fixture)});
  ${code}
})();`;
  return { html: html.replace(marker, marker + " frame-src " + frames + ";"), script };
}
