// One short lease for one live socket. The room supplies the nonce and pins
// the issuer, release and verification key independently of the browser.
import { toBase64Url } from "./crypto.js";
import { validLandArena } from "./land-wire.js";
import { landCombat } from "./land-combat.js";

const keyType = { name: "ECDSA", namedCurve: "P-256" };
const signature = { name: "ECDSA", hash: "SHA-256" };
const bytes = new TextEncoder();
const token = value => typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);
const lease = 60000;

// The approved socket is also emitted in the chamber's connect-src.
export function roomScope(issuer, release) {
  const { id, repository, file, origin, slug, roomURL, rooms, duels } = release;
  const parent = new URL(issuer), socket = new URL(roomURL);
  const local = parent.protocol === "http:" && parent.hostname === "127.0.0.1" &&
    socket.protocol === "ws:" && socket.hostname === parent.hostname && socket.port !== parent.port;
  const secure = parent.protocol === "https:" && socket.protocol === "wss:" &&
    socket.hostname !== parent.hostname && socket.hostname !== new URL(origin).hostname;
  if (rooms !== true || !(secure || local) || issuer !== parent.origin || !repository ||
      !/^[a-z0-9-]{1,48}$/.test(id) || !/^[a-z0-9.-]+$/.test(socket.hostname) ||
      roomURL !== socket.origin + "/room/" + id || !/^land-[a-z0-9-]+-[a-f0-9]{64}\.html$/.test(file) ||
      !file.startsWith("land-" + id + "-") || (duels != null && !validLandArena(duels)))
    throw new Error("Invalid self-hosted room");
  const scope = ["obl.land.room.1", issuer, roomURL, id, repository, file, origin,
    "/x/" + (slug || id), duels ? [duels.name, duels.x, duels.z, duels.floor] : null];
  if (release.voice === true) scope.push("voice-v1");
  const combat = landCombat(release.primaryCombat);
  if (combat.version !== 1) scope.push("primary-" + combat.version);
  return JSON.stringify(scope);
}

// Only the issuer imports a private JWK. The game never handles these frames.
export async function signLandIdentity(privateJwk, scope, nonce, visitor) {
  const key = await crypto.subtle.importKey("jwk", privateJwk, keyType, false, ["sign"]);
  const { subject, handle, revision } = visitor;
  const claim = JSON.stringify({ scope, nonce, expires: Date.now() + lease, subject, handle, revision });
  const proof = await crypto.subtle.sign(signature, key, bytes.encode(claim));
  return { type: "identity", claim, proof: toBase64Url(new Uint8Array(proof)) };
}

export async function landVerifier(publicJwk, issuer, release) {
  if (!publicJwk || publicJwk.d !== undefined) throw new Error("Pin only the OBL public key");
  const key = await crypto.subtle.importKey("jwk", publicJwk, keyType, false, ["verify"]);
  const scope = roomScope(issuer, release);
  return async (packet, nonce) => {
    if (!token(nonce) || packet?.type !== "identity" || typeof packet.claim !== "string" ||
        packet.claim.length > 3072 || typeof packet.proof !== "string" ||
        !/^[A-Za-z0-9_-]{86}$/.test(packet.proof)) return null;
    const raw = atob(packet.proof.replace(/-/g, "+").replace(/_/g, "/") + "==");
    const sig = Uint8Array.from(raw, c => c.charCodeAt(0));
    if (!await crypto.subtle.verify(signature, key, sig, bytes.encode(packet.claim))) return null;
    const claim = JSON.parse(packet.claim);
    const { expires, subject, handle, revision } = claim, now = Date.now();
    if (claim.scope !== scope || claim.nonce !== nonce || !Number.isSafeInteger(expires) ||
        expires <= now || expires > now + lease + 5000 || !token(subject) ||
        typeof handle !== "string" || !/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(handle) ||
        !(revision === null || typeof revision === "string" && /^[a-f0-9]{64}$/.test(revision))) return null;
    return { subject, handle, revision, expires };
  };
}
