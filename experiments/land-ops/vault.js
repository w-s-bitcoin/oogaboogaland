// Private R2 objects. Only the operator holds the Worker secret. Bind the
// ciphertext to the trusted receipt, including venue, environment and expiry.
import { archiveLimit, fingerprint } from "../native-lands/state.js";

const encoder = new TextEncoder();
const hour = 3600000;
const check = condition => { if (!condition) throw Error("Invalid or expired backup"); };
const path = ref => [ref.stage, ref.land, ref.id].join("/");
const aad = ref => encoder.encode(JSON.stringify([1, path(ref), ref.release, ref.revision, ref.at,
  ref.expires, ref.generation, ref.keyId, ref.digest]));

async function key(ring, id) {
  check(typeof id === "string" && /^[a-z0-9-]{1,32}$/.test(id) && Object.hasOwn(ring.keys, id));
  const bytes = Uint8Array.from(atob(ring.keys[id]), c => c.charCodeAt(0));
  check(bytes.length === 32);
  return crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function seal(env, now, report, source) {
  const { stage, land, release, revision, limits, monthly, mode, revoked } = report;
  const { generation, world } = source;
  const data = { release, revision, limits, monthly, mode, revoked, world };
  const expires = land === "valhodl" ? (world?.game.at ?? now) + hour : now + 24 * hour;
  check(expires > now && land === env.LAND && stage === env.STAGE);
  const ring = JSON.parse(env.BACKUP_KEYS);
  const ref = { stage, land, release, revision, at: now, expires, generation,
    id: crypto.randomUUID(), keyId: ring.active, digest: await fingerprint(data) };
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const body = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad(ref) },
    await key(ring, ref.keyId), encoder.encode(JSON.stringify(data)));
  const bytes = new Uint8Array(iv.length + body.byteLength);
  bytes.set(iv);
  bytes.set(new Uint8Array(body), iv.length);
  check(await env.ARCHIVES.put(path(ref), bytes, { onlyIf: { etagDoesNotMatch: "*" } }));
  return ref;
}

export async function open(env, ref, now) {
  check(ref && ref.stage === env.STAGE && ref.land === env.LAND && ref.at <= now && now < ref.expires);
  const object = await env.ARCHIVES.get(path(ref));
  check(object && object.size > 28 && object.size <= archiveLimit + 28);
  const bytes = new Uint8Array(await object.arrayBuffer());
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.subarray(0, 12), additionalData: aad(ref) },
    await key(JSON.parse(env.BACKUP_KEYS), ref.keyId), bytes.subarray(12));
  const data = JSON.parse(new TextDecoder().decode(plain));
  check(await fingerprint(data) === ref.digest && data.release === ref.release && data.revision === ref.revision);
  return data;
}

export async function prune(env, refs, now, generation) {
  const keep = [], remove = [];
  for (const ref of refs) {
    check(ref.stage === env.STAGE && ref.land === env.LAND);
    if (ref.expires <= now || generation && ref.generation !== generation) remove.push(path(ref));
    else keep.push(ref);
  }
  if (remove.length) await env.ARCHIVES.delete(remove);
  return keep;
}
