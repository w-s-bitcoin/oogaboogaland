// The chamber is the only client. Both operations require the same live OBL
// session. A returned arrival describes a visit, never a right to join a room.
import { allowed, clientIp, fromSite, getSessionFromRequest, json, readBody } from "./http.js";
import { randomToken, sha256Hex, toBase64Url } from "./crypto.js";
import { visibleRevisions } from "./appearance-revisions.js";
import { roomProof } from "./land-room.js";
import { roomBinding, releaseDigest, playerPolicy } from "./land-binding.js";
import { landCombat } from "./land-combat.js";
import { validLandArena } from "./land-wire.js";
import { roomScope, signLandIdentity } from "./land-identity.js";
import { breakwaterRelease, staging, production } from "./land/release.js";

const ID = "breakwater", PATH = "/x/" + ID;
const TOKEN = /^[A-Za-z0-9_-]{43}$/, DIGEST = /^[a-f0-9]{64}$/;
const token = value => typeof value === "string" && TOKEN.test(value);
const encode = text => new TextEncoder().encode(text);
const denied = () => json({ error: "visit_unavailable" }, 403);

// Keep a stable pseudonym within one land. A change of operator gets a new namespace.
const subjectFor = async (key, land, playerId) => {
  const secret = await crypto.subtle.importKey("raw", encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const bytes = encode(JSON.stringify(["obl.travel.1", land.id, land.repository, playerId]));
  return toBase64Url(new Uint8Array(await crypto.subtle.sign("HMAC", secret, bytes)));
};

// No default invitations. Install a release and a short test window together.
// The invite list is private configuration, never an asset or a request field.
export const landPilot = env => {
  const profile = breakwaterRelease(env.ENVIRONMENT);
  if (!profile || env.SITE_ORIGIN !== profile.parent || env.LAND_TRAVEL !== "1") return null;
  const pilot = env.BREAKWATER_PILOT;
  if (!pilot || pilot.digest !== profile.release ||
      !Number.isSafeInteger(pilot.until) || pilot.until <= Date.now() / 1000 ||
      !Array.isArray(pilot.players) || !pilot.players.length || pilot.players.length > 2 ||
      !pilot.players.every(id => Number.isSafeInteger(id) && id > 0)) return null;
  return { ...pilot, profile };
};

// Resolve from the owner's publication and the same moderation decision used
// by the public roster. A missing publication may use a pinned island bake
// or the default Ooga. A held or foreign publication must never fall through.
export const landAppearance = async (env, player, handle) => {
  const row = await env.DB.prepare(`SELECT d.stamp, c.player_id, c.digest, c.movements, c.pets, o.token,
      EXISTS(SELECT 1 FROM character_blocks WHERE player_id = ?2) AS blocked
    FROM appearance_decisions d LEFT JOIN character_published c ON c.handle = ?1
    LEFT JOIN appearance_owners o ON o.player_id = c.player_id WHERE d.id = 1`).bind(handle, player.id).first();
  if (!row || row.blocked) return null;
  if (row.player_id === null) {
    const bundled = (env.BREAKWATER_PILOT ?? env.LAND_TRAVEL_CATALOG).bundled;
    const digest = bundled && Object.hasOwn(bundled, handle) ? bundled[handle] : null;
    if (digest !== null && (typeof digest !== "string" || !DIGEST.test(digest))) return null;
    return { stamp: row.stamp, digest, revision: digest || "default" };
  }
  if (env.CHARACTER_REPOS !== "1" || row.player_id !== player.id || !row.token) return null;
  const [visible] = await visibleRevisions(env.DB, [{ ...row, kind: "character", subject: handle }]);
  if (!visible.digest) return null;
  return { stamp: row.stamp, digest: visible.digest, revision: visible.revision,
    pets: visible.pets, movements: visible.movements };
};

// Recheck the session and the publication decision in the write itself.
// Numbered parameters 1–8 are identical for issue and exchange.
const current = `EXISTS (SELECT 1 FROM sessions s JOIN players p ON s.player_id = p.id
  WHERE s.token_hash = ?1 AND p.id = ?6 AND p.login = ?7 AND p.banned_at IS NULL
    AND s.expires_at > unixepoch() AND NOT EXISTS (SELECT 1 FROM character_blocks WHERE player_id = p.id))
  AND (SELECT stamp FROM appearance_decisions WHERE id = 1) = ?8`;

export const handleLandTravel = async (request, env, url) => {
  // A closed or expired pilot must never fall through to the SDK catalog.
  const pilot = landPilot(env);
  if (env.SITE_ORIGIN === staging.parent || env.BREAKWATER_PILOT || url.pathname === PATH ||
      (env.SITE_ORIGIN === production.parent && !env.LAND_TRAVEL_CATALOG)) {
    if (!pilot || url.origin !== pilot.profile.parent) return json({ error: "not_found" }, 404);
    if (url.pathname === PATH) return chamber(request, env, url, pilot);
    if (!/^\/api\/land-travel\/(request|exchange|check|room-request|room\/breakwater)$/.test(url.pathname))
      return json({ error: "not_found" }, 404);
  }
  const probe = /^\/api\/land-travel\/health\/([a-z0-9-]{1,48})\/([a-f0-9]{64})(?:\/([a-f0-9]{64}))?$/.exec(url.pathname);
  if (probe && env.LAND_TRAVEL === "1") {
    const result = status => new Response(null, { status, headers: { "Cache-Control": "no-store" } });
    if (url.origin !== env.SITE_ORIGIN || url.search || request.method !== "GET") return result(404);
    const catalog = env.LAND_TRAVEL_CATALOG;
    const row = catalog?.releases?.find(r => r.id === probe[1] && r.managed === true);
    if (!row || catalog.chamber !== env.SITE_ORIGIN || probe[2] !== releaseDigest(row)) return result(410);
    if (probe[3] && (row.roomURL || !row.reviewId || probe[3] !== await sha256Hex(playerPolicy(row)))) return result(410);
    try { return result(await env[roomBinding(row.id)].getByName(row.id).reserve("probe", probe[2])); }
    catch { return result(503); }
  }
  const route = /^\/api\/land-travel\/(request|exchange|check|room-identity|room-request|room\/([a-z0-9-]{1,48}))$/.exec(url.pathname);
  if (env.LAND_TRAVEL !== "1" || !route) return json({ error: "not_found" }, 404);
  const socket = !!route[2], room = socket || route[1] === "room-request";
  const check = route[1] === "check";
  if (check && !pilot) return json({ error: "not_found" }, 404);
  const identity = route[1] === "room-identity";
  const method = socket ? "GET" : "POST";
  if (request.method !== method) return json({ error: "method_not_allowed" }, 405, { allow: method });
  if (url.origin !== env.SITE_ORIGIN || !fromSite(request, env.SITE_ORIGIN) || url.search) return denied();
  if (socket ? request.headers.get("origin") !== env.SITE_ORIGIN || request.headers.get("upgrade") !== "websocket" :
      request.headers.get("content-type") !== "application/json") return denied();
  const unavailable = () => json({ error: "unavailable" }, 503);
  const catalog = env.LAND_TRAVEL_CATALOG;
  if (!env.DB || !env.LAND_TRAVEL_LIMITER) return unavailable();
  if (pilot) {
    if (!env.LAND_BREAKWATER_ROOM) return unavailable();
  } else if (!Array.isArray(catalog?.releases) || catalog.chamber !== env.SITE_ORIGIN ||
      typeof env.LAND_TRAVEL_KEY !== "string" || env.LAND_TRAVEL_KEY.length < 32) return unavailable();
  try {
    if (!await allowed(env.LAND_TRAVEL_LIMITER, "ip:" + clientIp(request))) return json({ error: "rate_limited" }, 429);
    const found = await getSessionFromRequest(request, env, true);
    if (!found) return json({ error: "sign_in_required" }, 401);
    const { player, session, character } = found, { handle } = character;
    if (pilot && !pilot.players.includes(player.id)) return denied();
    if (!await allowed(env.LAND_TRAVEL_LIMITER, "player:" + player.id)) return json({ error: "rate_limited" }, 429);
    let data;
    if (socket) {
      const proof = roomProof(request.headers.get("sec-websocket-protocol"));
      if (!proof) return denied();
      data = { id: route[2], ...proof };
    } else {
      try { data = JSON.parse(await readBody(request, 2048)); } catch { return denied(); }
      if (!data || typeof data !== "object" || Object.keys(data).length !== (identity ? 7 : check ? 5 : 6)) return denied();
    }
    const issue = route[1] === "request" || route[1] === "room-request";
    const land = pilot ? { id: ID, origin: pilot.profile.origin, file: "land-" + ID + "-" + pilot.digest + ".html", rooms: true } :
      catalog.releases.find(row => row.id === data.id);
    if (!land || land.id !== data.id || (!pilot && !land.repository) || !land.file || !land.origin || land.origin === url.origin ||
        (room && (land.rooms !== true || land.roomURL)) ||
        (identity && (!land.roomURL || data.audience !== land.roomURL || land.rooms !== true))) return denied();
    const path = "/x/" + (land.slug || land.id);
    if (!socket && (data.file !== land.file || data.origin !== land.origin || data.path !== path)) return denied();
    // Poll only for an active visit. No new grant, session data or roster
    // is exposed. Solo visits must also stop on withdrawal or shutdown.
    if (check) {
      const look = await landAppearance(env, player, handle);
      if (!look || look.digest !== data.revision) return denied();
      const ready = await env.LAND_BREAKWATER_ROOM.getByName(ID).ready(pilot.digest, pilot.until);
      return ready ? json({ active: true }) : unavailable();
    }
    if (issue || identity ? !token(data.challenge) || !Object.hasOwn(data, "revision") :
        !token(data.code) || !token(data.verifier)) return denied();

    let managed, version;
    if (land.managed === true) {
      version = releaseDigest(land);
      if (!version || land.roomURL || !env[roomBinding(land.id)]) return unavailable();
      managed = env[roomBinding(land.id)].getByName(land.id);
      const code = await managed.reserve("visit", version);
      if (code !== 204) return json({ error: "unavailable" }, code);
    } else if (room && !pilot && !env.LAND_ROOMS) return denied();
    const look = await landAppearance(env, player, handle);
    if (!look || ((issue || identity) && data.revision !== look.digest)) return denied();
    if (identity) {
      // Renewals use the same session, moderation and public body checks.
      // Neither the operator nor a land package supplies the visitor's name.
      const scope = roomScope(env.SITE_ORIGIN, land);
      const subject = await subjectFor(env.LAND_TRAVEL_KEY, land, player.id);
      return json(await signLandIdentity(JSON.parse(env.LAND_ROOM_SIGNING_JWK), scope, data.challenge,
        { subject, handle, revision: look.digest }));
    }
    const target = [land.repository, land.origin, land.file, path];
    if (room) target.push("room-v1");
    const combat = landCombat(land.primaryCombat);
    if (room && combat.version !== 1) target.push("primary-" + combat.version);
    if (room && land.voice === true) target.push("voice-v1");
    if (room && land.duels) {
      if (!validLandArena(land.duels)) return denied();
      target.push(land.duels);
    }
    const destination = JSON.stringify(pilot ?
      [land.origin, land.file, PATH, room ? "room-v1" : "visit-v1", pilot.until] : target);
    const revision = JSON.stringify([handle, look.revision]);
    const code = issue ? randomToken() : data.code;
    const args = [session.token_hash, land.id, await sha256Hex(code), destination, revision,
      player.id, player.login, look.stamp];
    if (issue) {
      const result = await env.DB.prepare(`INSERT INTO land_travel_grants
        (session_hash, land_id, code_hash, destination, appearance, challenge, expires_at)
        SELECT ?1, ?2, ?3, ?4, ?5, ?9, unixepoch() + 30 WHERE ${current}
        ON CONFLICT(session_hash, land_id) DO UPDATE SET code_hash = excluded.code_hash,
          destination = excluded.destination, appearance = excluded.appearance,
          challenge = excluded.challenge, expires_at = excluded.expires_at`)
        .bind(...args, data.challenge).run();
      return result.meta.changes === 1 ? json({ code }) : denied();
    }
    const proof = toBase64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", encode(data.verifier))));
    // A competing exchange must win this same deletion. No isolate-local state.
    const result = await env.DB.prepare(`DELETE FROM land_travel_grants WHERE session_hash = ?1
      AND land_id = ?2 AND code_hash = ?3 AND destination = ?4 AND appearance = ?5
      AND challenge = ?9 AND expires_at > unixepoch() AND ${current}`).bind(...args, proof).run();
    if (result.meta.changes !== 1) return denied();
    if (pilot) {
      if (!landPilot(env)) return denied();
      const targetRoom = env.LAND_BREAKWATER_ROOM.getByName(ID);
      if (socket) return await targetRoom.fetch("https://land-room.internal/join", {
        headers: { upgrade: "websocket", "x-land-release": pilot.digest, "x-land-owner": String(player.id),
          "x-land-session": session.token_hash, "x-land-handle": handle, "x-land-digest": look.digest || "" }
      });
      // The frame pass is independent of the grant and never sent to game code.
      const result = await targetRoom.frame(pilot.digest, pilot.until);
      const pass = pilot.profile.scenery ? result?.pass : result;
      if (!token(pass) || (pilot.profile.scenery && !token(result.scenery))) return unavailable();
      return json({ mode: "account", id: ID, subject: randomToken(), handle, revision: look.digest, pass,
        ...(pilot.profile.scenery ? { scenery: result.scenery } : {}) });
    }
    if (socket) {
      // Never forward browser headers, cookies, the ticket or the verifier.
      const targetRoom = managed || env.LAND_ROOMS.getByName(await sha256Hex(JSON.stringify([land.id, destination])));
      return await targetRoom.fetch("https://land-room.internal/join", {
        headers: { upgrade: "websocket", "x-land-owner": String(player.id),
          ...(managed ? { "x-land-release": version } : {}),
          ...(managed && data.roster ? { "x-land-roster": String(data.roster) } : {}),
          "x-land-combat": String(combat.version),
          ...(land.duels ? { "x-land-arena": JSON.stringify(land.duels) } : {}),
          ...(land.voice === true ? { "x-land-voice": "1" } : {}),
          "x-land-handle": handle, "x-land-digest": look.digest || "", "x-land-session": session.token_hash }
      });
    }
    const subject = await subjectFor(env.LAND_TRAVEL_KEY, land, player.id);
    return json({ mode: "account", id: land.id, subject, handle, revision: look.digest });
  } catch { return unavailable(); }
};

// Only the invited page can frame this release. Start from the normal hosted
// chamber so the same renderer, wardrobe, sign-in and menu code stay in charge.
async function chamber(request, env, url, pilot) {
  if (request.method !== "GET" || url.search) return denied();
  const unavailable = () => json({ error: "unavailable" }, 503);
  if (!env.LAND_BREAKWATER_ROOM || !env.LAND_TRAVEL_LIMITER || !env.ASSETS) return unavailable();
  try {
    if (!await allowed(env.LAND_TRAVEL_LIMITER, "ip:" + clientIp(request))) return json({ error: "rate_limited" }, 429);
    const found = await getSessionFromRequest(request, env, true);
    if (!found) return new Response(null, { status: 302, headers: {
      location: "/auth/login?next=" + encodeURIComponent(PATH), "cache-control": "no-store" } });
    if (!pilot.players.includes(found.player.id) || !found.character) return denied();
    const look = await landAppearance(env, found.player, found.character.handle);
    if (!look || look.digest !== null && !DIGEST.test(look.digest)) return denied();
    const asset = await env.ASSETS.fetch(new Request(pilot.profile.parent + "/bifrost"));
    if (asset.status !== 200) return unavailable();
    const html = await asset.text(), policy = "worker-src 'self';";
    const marker = '<meta name="referrer" content="no-referrer">';
    if (!html.includes(policy) || !html.includes(marker) || html.includes("frame-src ")) return unavailable();
    const start = '<script src="/land-visit.js" data-appearance="' + (look.digest || "default") +
      '" data-origin="' + pilot.profile.origin + '" data-scenery="' + (pilot.profile.sceneryBytes || 0) +
      '" data-release="' + pilot.digest + '" data-until="' + pilot.until +
      '"></script><link rel="stylesheet" href="/land-visit.css">';
    return new Response(html.replace(policy, policy + " frame-src " + pilot.profile.origin + ";").replace(marker, marker + start),
      { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store",
        "referrer-policy": "no-referrer", "x-frame-options": "DENY", "x-content-type-options": "nosniff",
        "permissions-policy": "microphone=(self), camera=(), geolocation=()", "x-robots-tag": "noindex" } });
  } catch { return unavailable(); }
}
