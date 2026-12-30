// The chamber is the only client. Both operations require the same live OBL
// session. A returned arrival describes a visit, never a right to join a room.
import { allowed, clientIp, fromSite, getSessionFromRequest, json, readBody } from "./http.js";
import { randomToken, sha256Hex, toBase64Url } from "./crypto.js";
import { visibleRevisions } from "./appearance-revisions.js";
import { roomProof } from "./land-room.js";
import { roomBinding, releaseDigest } from "./land-binding.js";
import { landCombat } from "./land-combat.js";
import { validLandArena } from "./land-wire.js";
import { roomScope, signLandIdentity } from "./land-identity.js";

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

// Resolve from the owner's publication and the same moderation decision used
// by the public roster. A missing publication may use a pinned island bake
// or the default Ooga. A held or foreign publication must never fall through.
async function appearance(env, player, handle) {
  const row = await env.DB.prepare(`SELECT d.stamp, c.player_id, c.digest, c.movements, c.pets, o.token,
      EXISTS(SELECT 1 FROM character_blocks WHERE player_id = ?2) AS blocked
    FROM appearance_decisions d LEFT JOIN character_published c ON c.handle = ?1
    LEFT JOIN appearance_owners o ON o.player_id = c.player_id WHERE d.id = 1`).bind(handle, player.id).first();
  if (!row || row.blocked) return null;
  if (row.player_id === null) {
    const bundled = env.LAND_TRAVEL_CATALOG.bundled;
    const digest = bundled && Object.hasOwn(bundled, handle) ? bundled[handle] : null;
    if (digest !== null && (typeof digest !== "string" || !DIGEST.test(digest))) return null;
    return { stamp: row.stamp, digest, revision: digest || "default" };
  }
  if (env.CHARACTER_REPOS !== "1" || row.player_id !== player.id || !row.token) return null;
  const [visible] = await visibleRevisions(env.DB, [{ ...row, kind: "character", subject: handle }]);
  if (!visible.digest) return null;
  return { stamp: row.stamp, digest: visible.digest, revision: visible.revision };
}

// Recheck the session and the publication decision in the write itself.
// Numbered parameters 1–8 are identical for issue and exchange.
const current = `EXISTS (SELECT 1 FROM sessions s JOIN players p ON s.player_id = p.id
  WHERE s.token_hash = ?1 AND p.id = ?6 AND p.login = ?7 AND p.banned_at IS NULL
    AND s.expires_at > unixepoch() AND NOT EXISTS (SELECT 1 FROM character_blocks WHERE player_id = p.id))
  AND (SELECT stamp FROM appearance_decisions WHERE id = 1) = ?8`;

export const handleLandTravel = async (request, env, url) => {
  const probe = /^\/api\/land-travel\/health\/([a-z0-9-]{1,48})\/([a-f0-9]{64})$/.exec(url.pathname);
  if (probe && env.LAND_TRAVEL === "1") {
    const result = status => new Response(null, { status, headers: { "Cache-Control": "no-store" } });
    if (url.origin !== env.SITE_ORIGIN || url.search || request.method !== "GET") return result(404);
    const catalog = env.LAND_TRAVEL_CATALOG;
    const row = catalog?.releases?.find(r => r.id === probe[1] && r.managed === true);
    if (!row || catalog.chamber !== env.SITE_ORIGIN || probe[2] !== releaseDigest(row)) return result(410);
    try { return result(await env[roomBinding(row.id)].getByName(row.id).reserve("probe", probe[2])); }
    catch { return result(503); }
  }
  const route = /^\/api\/land-travel\/(request|exchange|room-identity|room-request|room\/([a-z0-9-]{1,48}))$/.exec(url.pathname);
  if (env.LAND_TRAVEL !== "1" || !route) return json({ error: "not_found" }, 404);
  const socket = !!route[2], room = socket || route[1] === "room-request";
  const identity = route[1] === "room-identity";
  const method = socket ? "GET" : "POST";
  if (request.method !== method) return json({ error: "method_not_allowed" }, 405, { allow: method });
  if (url.origin !== env.SITE_ORIGIN || !fromSite(request, env.SITE_ORIGIN) || url.search) return denied();
  if (socket ? request.headers.get("origin") !== env.SITE_ORIGIN || request.headers.get("upgrade") !== "websocket" :
      request.headers.get("content-type") !== "application/json") return denied();
  const unavailable = () => json({ error: "unavailable" }, 503);
  const catalog = env.LAND_TRAVEL_CATALOG;
  if (!env.DB || !env.LAND_TRAVEL_LIMITER || !Array.isArray(catalog?.releases) || catalog.chamber !== env.SITE_ORIGIN ||
      typeof env.LAND_TRAVEL_KEY !== "string" || env.LAND_TRAVEL_KEY.length < 32) return unavailable();
  try {
    if (!await allowed(env.LAND_TRAVEL_LIMITER, "ip:" + clientIp(request))) return json({ error: "rate_limited" }, 429);
    const found = await getSessionFromRequest(request, env, true);
    if (!found) return json({ error: "sign_in_required" }, 401);
    const { player, session, character } = found, { handle } = character;
    if (!await allowed(env.LAND_TRAVEL_LIMITER, "player:" + player.id)) return json({ error: "rate_limited" }, 429);
    let data;
    if (socket) {
      const proof = roomProof(request.headers.get("sec-websocket-protocol"));
      if (!proof) return denied();
      data = { id: route[2], ...proof };
    } else {
      try { data = JSON.parse(await readBody(request, 2048)); } catch { return denied(); }
      if (!data || typeof data !== "object" || Object.keys(data).length !== (identity ? 7 : 6)) return denied();
    }
    const issue = route[1] === "request" || route[1] === "room-request";
    const land = catalog.releases.find(row => row.id === data.id);
    if (!land || !land.repository || !land.file || !land.origin || land.origin === url.origin ||
        (room && (land.rooms !== true || land.roomURL)) ||
        (identity && (!land.roomURL || data.audience !== land.roomURL || land.rooms !== true))) return denied();
    const path = "/x/" + (land.slug || land.id);
    if (!socket && (data.file !== land.file || data.origin !== land.origin || data.path !== path)) return denied();
    if (issue || identity ? !token(data.challenge) || !Object.hasOwn(data, "revision") :
        !token(data.code) || !token(data.verifier)) return denied();

    let managed, version;
    if (land.managed === true) {
      version = releaseDigest(land);
      if (!version || land.roomURL || !env[roomBinding(land.id)]) return unavailable();
      managed = env[roomBinding(land.id)].getByName(land.id);
      const code = await managed.reserve("visit", version);
      if (code !== 204) return json({ error: "unavailable" }, code);
    } else if (room && !env.LAND_ROOMS) return denied();
    const look = await appearance(env, player, handle);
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
    const destination = JSON.stringify(target);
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
