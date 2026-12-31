// Contract: the sign-in callback, /api/me and travel agree on the owner.
// Only the identity provider and rate limiter are local stand-ins.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { memoryD1 } from "./cloudflare-host.mjs";
import { routeFixture } from "./routes.mjs";
import { randomToken } from "../src/crypto.js";
import { playerPolicy } from "../src/land-binding.js";
import { appearances } from "../src/appearance-revisions.js";
import { LandRoster, LandRoom } from "../src/land-room.js";
import { validLandPose } from "../src/land-wire.js";
import { landVerifier, roomScope, signLandIdentity } from "../src/land-identity.js";
import { createVerifiedLandRoom } from "../../experiments/player-sdk/room-server.mjs";
import { VISUAL_LOWS, VISUAL_LIMITS } from "../src/protocol.js";

const origin = "https://site.test";
const arena = { name: "Pier", x: [-2,2], z: [0,12], floor: .067 };
const coast = { id: "coast", origin: "https://coast.lands.test", file: "land-coast-" + "a".repeat(64) + ".html", path: "/x/coast" };
const port = { id: "port", origin: "https://port.lands.test", file: "land-port-" + "b".repeat(64) + ".html", path: "/x/harbor" };
const catalog = { chamber: origin, releases: [{ ...coast, repository: "owner/coast" },
  { ...port, repository: "builder/port", slug: "harbor" }], bundled: {} };
const verifier = randomToken(), challenge = createHash("sha256").update(verifier).digest("base64url");

test("contract: an authenticated visit belongs to one session, one visible character and one reviewed release", async t => {
  const DB = memoryD1(new URL("../migrations/", import.meta.url));
  t.after(() => DB.raw.close());
  const env = { DB, SITE_ORIGIN: origin, GITHUB_CLIENT_ID: "local", LAND_TRAVEL: "1",
    LAND_TRAVEL_CATALOG: catalog, LAND_TRAVEL_KEY: randomToken(), LAND_TRAVEL_LIMITER: { limit: async () => ({ success: true }) } };
  const profile = { login: "ooga-dev", id: 123, type: "User" };
  const { worker, LandSessions, ManagedLandSessions } = routeFixture({ fetcher: async url => {
    if (url === "https://github.com/login/oauth/access_token") return Response.json({ access_token: "fixture" });
    assert.equal(url, "https://api.github.com/user");
    return Response.json(profile);
  } });
  const request = (p, opts) => worker.fetch(new Request(origin + p, opts), env);
  async function login() {
    const start = await request("/auth/login?next=%2Fx%2Fcoast");
    const state = new URL(start.headers.get("location")).searchParams.get("state");
    const finish = await request("/auth/callback?code=fixture&state=" + state,
      { headers: { cookie: start.headers.get("set-cookie").split(";")[0] } });
    assert.equal(finish.headers.get("location"), coast.path);
    return finish.headers.getSetCookie().find(s => s.startsWith("__Host-obl_session=")).split(";")[0];
  }
  const cookie = await login(), other = await login();
  const me = await (await request("/api/me", { headers: { cookie } })).json();
  assert.equal(me.character.handle, profile.login);
  const post = (op, body, who = cookie) => request("/api/land-travel/" + op, {
    method: "POST", headers: { cookie: who, origin, "content-type": "application/json" }, body: JSON.stringify(body)
  });
  const ask = (revision = null, dest = coast) => post("request", { ...dest, challenge, revision });
  const visit = (code, who = cookie, dest = coast) => post("exchange", { ...dest, code, verifier }, who);
  const issue = async (revision, dest) => {
    const result = await ask(revision, dest);
    assert.equal(result.status, 200);
    assert.equal(result.headers.get("cache-control"), "no-store");
    return (await result.json()).code;
  };
  env.LAND_TRAVEL = "0";
  assert.equal((await ask()).status, 404);
  env.LAND_TRAVEL = "1";
  const limiter = env.LAND_TRAVEL_LIMITER;
  env.LAND_TRAVEL_LIMITER = null;
  assert.equal((await ask()).status, 503);
  env.LAND_TRAVEL_LIMITER = { limit: async ({ key }) => ({ success: !key.startsWith("player:") }) };
  assert.equal((await ask()).status, 429);
  env.LAND_TRAVEL_LIMITER = limiter;
  assert.equal((await post("request", { ...coast, challenge, revision: null }, "ooga-last-github=ooga-dev")).status, 401);
  assert.equal((await ask(null, { ...coast, file: "other.html" })).status, 403);
  assert.equal((await ask(null, { ...coast, origin: port.origin })).status, 403);
  assert.equal((await ask(null, { ...coast, handle: "someone" })).status, 403);
  const previous = await issue(), code = await issue();
  assert.equal((await visit(previous)).status, 403);
  assert.equal((await post("exchange", { ...coast, code, verifier: randomToken() })).status, 403);
  assert.equal((await visit(code, other)).status, 403);
  assert.equal((await visit(code, cookie, port)).status, 403);
  const results = await Promise.all([visit(code), visit(code)]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 403]);
  const arrival = await results.find(r => r.ok).json();
  assert.match(arrival.subject, /^[\w-]{43}$/);
  assert.deepEqual(arrival, { mode: "account", id: coast.id, handle: me.character.handle, revision: null, subject: arrival.subject });
  const elsewhere = await (await visit(await issue(null, port), cookie, port)).json();
  assert.notEqual(elsewhere.subject, arrival.subject);
  // Contract: a fresh room grant is scoped to the approved release and login.
  const roomRequest = () => post("room-request", { ...coast, challenge, revision: null });
  const connect = (code, who = cookie, extra = "") => request("/api/land-travel/room/coast", { headers: {
    origin, cookie: who, upgrade: "websocket", "sec-websocket-protocol": "obl.land.v1, code."+code+", proof."+verifier+extra
  } });
  assert.equal((await roomRequest()).status, 403);
  let forwarded;
  env.LAND_ROOMS = { getByName: key => ({ fetch: (url, init) => {
    forwarded = { key, headers: new Headers(init.headers) };
    return new Response("joined");
  } }) };
  assert.equal((await roomRequest()).status, 403);
  env.LAND_TRAVEL_CATALOG = { ...catalog, releases: [{ ...coast, repository:"owner/coast", rooms: true }] };
  assert.equal((await connect(await issue())).status, 403);
  const ticket = (await (await roomRequest()).json()).code;
  assert.equal((await visit(ticket)).status, 403);
  assert.equal((await connect(ticket,other)).status, 403);
  assert.equal((await connect(ticket)).status, 200);
  assert.equal((await connect(ticket)).status, 403);
  assert.match(forwarded.key, /^[0-9a-f]{64}$/);
  assert.equal(forwarded.headers.get("x-land-handle"), me.character.handle);
  assert.equal(forwarded.headers.has("cookie"), false);
  assert.equal(forwarded.headers.has("sec-websocket-protocol"), false);
  assert.equal(forwarded.headers.has("x-land-arena"), false);
  env.LAND_TRAVEL_CATALOG.releases[0].duels = arena;
  const grant = await roomRequest();
  assert.equal(grant.status,200);
  const duelTicket = (await grant.json()).code;
  assert.equal((await connect(duelTicket)).status, 200);
  assert.deepEqual(JSON.parse(forwarded.headers.get("x-land-arena")),arena);
  assert.equal(forwarded.headers.has("x-land-voice"),false);
  const silent = (await (await roomRequest()).json()).code;
  env.LAND_TRAVEL_CATALOG.releases[0].voice = true;
  assert.equal((await connect(silent)).status,403);
  assert.equal((await connect((await (await roomRequest()).json()).code)).status,200);
  assert.equal(forwarded.headers.get("x-land-voice"),"1");
  assert.equal(forwarded.headers.get("x-land-combat"),"1");
  const originalKey=forwarded.key, classic=(await (await roomRequest()).json()).code;
  env.LAND_TRAVEL_CATALOG.releases[0].primaryCombat=2;
  assert.equal((await connect(classic)).status,403);
  assert.equal((await connect((await (await roomRequest()).json()).code)).status,200);
  assert.equal(forwarded.headers.get("x-land-combat"),"2");
  assert.notEqual(forwarded.key,originalKey);
  // A failed room must not block account lookup or a visit to another release.
  const rooms = env.LAND_ROOMS;
  env.LAND_ROOMS = { getByName: () => ({ fetch: async () => { throw new Error("room offline"); } }) };
  const failed = (await (await roomRequest()).json()).code;
  assert.equal((await connect(failed)).status, 503);
  assert.equal((await request("/api/me",{headers:{cookie}})).status, 200);
  env.LAND_TRAVEL_CATALOG.releases.push(catalog.releases[1]);
  assert.equal((await visit(await issue(null,port),cookie,port)).status, 200);
  env.LAND_ROOMS = rooms;
  assert.equal((await connect(failed)).status, 403);
  const oldRelease = (await (await roomRequest()).json()).code;
  env.LAND_TRAVEL_CATALOG.releases[0].file = "updated.html";
  assert.equal((await connect(oldRelease)).status, 403);
  // A managed release cannot silently fall back to the shared pilot namespace.
  env.LAND_TRAVEL_CATALOG.releases[0] = { ...coast, repository: "owner/coast", rooms: true, managed: true };
  assert.equal((await roomRequest()).status, 503);
  const health = "/api/land-travel/health/coast/" + "a".repeat(64);
  assert.equal((await request(health)).status, 503);
  let available = true;
  env.LAND_COAST_ROOM = { getByName: name => ({
    reserve(kind, version) {
      assert.equal(name, "coast");
      assert.equal(version, "a".repeat(64));
      return available ? 204 : 410;
    },
    fetch(url, init) {
      forwarded = { key: name, headers: new Headers(init.headers) };
      return new Response("joined");
    }
  }) };
  assert.equal((await request(health)).status, 204);
  // Cached consent cannot outlive an operator changing a grant for the same package.
  const managed = env.LAND_TRAVEL_CATALOG.releases[0];
  managed.reviewId = "c".repeat(64);
  const pinned = health + "/" + createHash("sha256").update(playerPolicy(managed)).digest("hex");
  assert.equal((await request(pinned)).status, 204);
  managed.voice = true;
  assert.equal((await request(pinned)).status, 410);
  delete managed.voice;
  delete managed.reviewId;
  assert.equal((await connect((await (await roomRequest()).json()).code)).status, 200);
  assert.equal(forwarded.key, "coast");
  assert.equal(forwarded.headers.get("x-land-release"), "a".repeat(64));
  assert.equal(forwarded.headers.has("cookie"), false);
  assert.equal(forwarded.headers.has("x-land-roster"), false);
  const expanded = (await (await roomRequest()).json()).code;
  assert.equal((await connect(expanded, cookie, ", roster.999")).status, 403);
  assert.equal((await connect(expanded, cookie, ", roster.32")).status, 200);
  assert.equal(forwarded.headers.get("x-land-roster"), "32");
  assert.equal(forwarded.headers.has("sec-websocket-protocol"), false);
  const props = { land: "coast", stage: "local", release: "a".repeat(64), reviewId: "c".repeat(64) };
  const scope = { ...env, ENVIRONMENT: "local", LAND_TRAVEL_CATALOG: { chamber: origin,
    releases: [{ ...env.LAND_TRAVEL_CATALOG.releases[0], reviewId: props.reviewId }] } };
  const sessions = new ManagedLandSessions({ props }, scope);
  assert.equal(sessions.look, undefined);
  assert.equal(new LandSessions({}, scope).looks, undefined);
  const seats = [{ owner: Number(forwarded.headers.get("x-land-owner")), session: forwarded.headers.get("x-land-session") }];
  assert.deepEqual(await sessions.check(seats), [true]);
  assert.ok((await sessions.looks(seats))[0].equipment);
  for (const field of ["stage", "land", "release", "reviewId"])
    assert.throws(() => new ManagedLandSessions({ props: { ...props, [field]: "wrong" } }, scope).looks(seats), /Inactive/);
  scope.LAND_TRAVEL_CATALOG.releases = [];
  assert.throws(() => sessions.check(seats), /Inactive/);
  available = false;
  assert.equal((await request(health)).status, 410);
  assert.equal((await roomRequest()).status, 410);
  assert.equal((await request("/api/me", { headers: { cookie } })).status, 200);
  env.LAND_TRAVEL_CATALOG = catalog;
  delete env.LAND_ROOMS;
  // A self-hosted operator gets a scoped identity without the OBL room
  // binding. Both the account and its active body still come from OBL.
  const external = { ...catalog.releases[0], rooms:true, roomURL:"wss://rooms.builder.test/room/coast" };
  env.LAND_TRAVEL_CATALOG = { ...catalog, releases:[external] };
  const pair = await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},true,["sign","verify"]);
  const publicKey = await crypto.subtle.exportKey("jwk",pair.publicKey);
  const identity = (fields={},who=cookie) => post("room-identity",
    {...coast,challenge,revision:null,audience:external.roomURL,...fields},who);
  assert.equal((await identity()).status,503);
  env.LAND_ROOM_SIGNING_JWK = JSON.stringify(await crypto.subtle.exportKey("jwk",pair.privateKey));
  assert.equal((await identity({},"")).status,401);
  assert.equal((await identity({revision:"a".repeat(64)})).status,403);
  assert.equal((await identity({audience:"wss://another.test/room/coast"})).status,403);
  const signed = await identity();
  assert.equal(signed.status,200);
  assert.equal(signed.headers.get("cache-control"),"no-store");
  const packet = await signed.json(), claim = JSON.parse(packet.claim);
  assert.deepEqual(Object.keys(claim).sort(),["expires","handle","nonce","revision","scope","subject"]);
  const verify = await landVerifier(publicKey,origin,external);
  const who = await verify(packet,challenge);
  assert.equal(who.handle,me.character.handle);
  assert.equal(who.subject,arrival.subject);
  assert.equal(who.revision,null);
  assert.equal(await verify(packet,randomToken()),null);
  for (const change of [{repository:"another/coast"},{file:coast.file.replace("a".repeat(64),"b".repeat(64))},
    {roomURL:"wss://rooms.other.test/room/coast"},{duels:arena},{voice:true},{primaryCombat:2}]) {
    const otherVerifier = await landVerifier(publicKey,origin,{...external,...change});
    assert.equal(await otherVerifier(packet,challenge),null);
  }
  DB.raw.prepare("UPDATE players SET banned_at = unixepoch() WHERE id = ?").run(profile.id);
  assert.equal((await identity()).status,401);
  DB.raw.prepare("UPDATE players SET banned_at = NULL WHERE id = ?").run(profile.id);
  env.LAND_TRAVEL_CATALOG = catalog;
  assert.equal((await identity()).status,403);
  delete env.LAND_ROOM_SIGNING_JWK;
  const expired = await issue();
  DB.raw.exec("UPDATE land_travel_grants SET expires_at = unixepoch()");
  assert.equal((await visit(expired)).status, 403);
  const paused = await issue();
  const moved = { ...coast, origin: "https://coast.moved.test" };
  env.LAND_TRAVEL_CATALOG = { ...catalog, releases: [{ ...catalog.releases[0], ...moved }] };
  assert.equal((await visit(paused, cookie, moved)).status, 403);
  env.LAND_TRAVEL_CATALOG = { ...catalog, releases: [catalog.releases[1]] };
  assert.equal((await visit(paused)).status, 403);
  env.LAND_TRAVEL_CATALOG = catalog;
  const suspended = await issue();
  DB.raw.prepare("UPDATE players SET banned_at = unixepoch() WHERE id = ?").run(profile.id);
  assert.equal((await visit(suspended)).status, 401);
  DB.raw.prepare("UPDATE players SET banned_at = NULL WHERE id = ?").run(profile.id);

  env.CHARACTER_REPOS = "1";
  const digest = "a".repeat(64);
  DB.raw.prepare(`INSERT INTO character_published (handle, player_id, digest, body, commit_sha, data, published_at)
    VALUES (?, ?, ?, 'hero-1', 'revision', x'00', unixepoch())`).run(profile.login, profile.id, digest);
  assert.equal((await ask()).status, 403);
  const current = await (await visit(await issue(digest))).json();
  assert.equal(current.revision, digest);
  assert.equal(current.subject, arrival.subject);
  // The public body is unchanged, but the publication's motion has changed.
  const changed = await issue(digest);
  DB.raw.exec("UPDATE character_published SET movements = '{}'");
  assert.equal((await visit(changed)).status, 403);
  const removed = await issue(digest);
  const [look] = await appearances(DB, "character", profile.login);
  DB.raw.prepare("INSERT INTO appearance_quarantine (revision,player_id,kind,subject,created_at) VALUES (?,?,'character',?,unixepoch())")
    .run(look.revision, profile.id, profile.login);
  assert.equal((await visit(removed)).status, 403);
  assert.equal((await ask(digest)).status, 403);
  DB.raw.exec("DELETE FROM character_published");
  assert.equal((await visit(removed)).status, 403);
  const last = await issue();
  assert.equal((await request("/auth/logout", { method: "POST", headers: { origin, cookie } })).status, 204);
  assert.equal((await visit(last)).status, 401);
  assert.equal(DB.raw.prepare("SELECT count(*) AS n FROM land_travel_grants").get().n, 0);
});

test("rule: land rooms enforce capacity, one seat per account, privacy and idle expiry", () => {
  const socket = () => ({ send(data) { this.last = data; }, close(code) { this.closed = code; } });
  const room = new LandRoster(), a = socket(), b = socket(), fresh = socket();
  const first = { owner: 101, session: "private", handle: "Visitor" };
  room.join(a, first, 0);
  room.join(b, { owner: 102, handle: "Tidewalker" }, 0);
  assert.deepEqual(JSON.parse(a.last).players, JSON.parse(b.last).players);
  assert.deepEqual(Object.keys(JSON.parse(a.last).players[0]), ["id","handle"]);
  assert.notEqual(JSON.parse(a.last).self, JSON.parse(b.last).self);
  room.join(fresh,first,100);
  room.leave(a);
  assert.equal(a.closed,4001);
  assert.equal(room.seats.size,2);
  for (let owner=103;owner<109;owner++) room.join(socket(),{owner,handle:"Player"+owner},500);
  const extra=socket();
  room.join(extra,{owner:109,handle:"Last"},500);
  assert.equal(extra.closed,4002);
  room.message(b,"ping",50000);
  assert.equal(b.last,"pong");
  room.sweep(91000);
  assert.equal(room.seats.size,1);
  assert.equal(JSON.parse(b.last).players.length,1);
  room.message(b,"roster",95000);
  assert.equal(room.seats.size,0);
  assert.equal(b.closed,4003);
});

test("contract: only approved bodies and bounded poses follow a seat, including late arrivals", () => {
  const socket = () => ({ inbox: [], send(data) { this.inbox.push(JSON.parse(data)); }, close(code) { this.closed = code; } });
  const room = new LandRoster(), a = socket(), b = socket();
  const digest = "b".repeat(64);
  const seat = room.join(a, { owner: 19, handle: "Apple", digest }, 0);
  const appearance = { equipment: {}, away: false, pets: null, movements: null, outfit: null };
  const data = [1,2,3,0,1,2,3,100,...VISUAL_LIMITS,4,5,6,0,1];
  assert.ok(validLandPose([0,0,0,0,0,0,0,0,...VISUAL_LOWS]));
  assert.ok(validLandPose(data));
  assert.ok(!validLandPose([...data,0]));
  assert.ok(!validLandPose([Infinity,...data.slice(1)]));
  assert.ok(!validLandPose(data.with(11,16384)));
  room.message(a, JSON.stringify(appearance), 1);
  room.message(a, JSON.stringify(data), 2);
  const second = room.join(b, { owner: 20, handle: "Tidewalker" }, 5);
  assert.notEqual(second.slot, seat.slot);
  assert.deepEqual(b.inbox.slice(1), [
    { type: "profile", id: seat.id, digest, appearance }, { type: "pose", id: seat.id, data }
  ]);
  assert.ok(a.inbox.every(m => m.type === "roster"));
  for (let i=0;i<100;i++) room.message(a, JSON.stringify(data), 100);
  assert.ok(b.inbox.length <= 7);
  room.message(a, JSON.stringify({ ...appearance, id: second.id }), 2000);
  assert.equal(a.closed,4003);
  assert.deepEqual(b.inbox.at(-1).players.map(p => p.id), [second.id]);
});

test("contract: only present peers hear pulses, switches survive until the last departure", () => {
  const socket = () => ({ inbox: [], send(data) { this.inbox.push(JSON.parse(data)); },
    serializeAttachment(seat) { this.saved = structuredClone(seat); }, close(code) { this.closed = code; } });
  const room = new LandRoster(), a = socket(), b = socket(), c = socket();
  const apple = room.join(a,{owner:1,handle:"Apple"},0);
  room.join(b,{owner:2,handle:"Tidewalker"},0);
  const pulse = JSON.stringify({action:"pulse",key:0,value:80});
  room.message(a,pulse,100);
  room.message(a,pulse,120);
  assert.deepEqual(b.inbox.filter(m=>m.type==="pulse"),[{type:"pulse",id:apple.id,key:0,value:80}]);
  assert.equal(a.inbox.at(-1).type,"roster");
  const activate = key => JSON.stringify({action:"activate",key});
  room.message(a,activate(0),130);
  room.message(b,activate(1),130);
  const n = a.inbox.length;
  room.message(b,activate(0),140);
  assert.equal(a.inbox.length,n);
  for (const ws of [a,b]) {
    assert.equal(ws.inbox.at(-1).flags,3);
    assert.equal(ws.saved.flags,3);
  }
  room.join(c,{owner:3,handle:"Late"},150);
  assert.equal(c.inbox.length,1);
  assert.equal(c.inbox[0].flags,3);
  room.message(a,JSON.stringify({action:"pulse",key:1,value:50,id:"other"}),300);
  room.message(b,activate(16),310);
  room.message(c,JSON.stringify({action:"pulse",key:0,value:101}),320);
  for (const ws of [a,b,c]) assert.equal(ws.closed,4003);
  const next = socket();
  room.join(next,{owner:4,handle:"New"},400);
  assert.equal(next.inbox[0].flags,0);
});

test("rule: proximity audio needs mutual consent, live seats and fresh poses in range", () => {
  const socket = () => ({
    heard:[], send(data) { if (data instanceof ArrayBuffer) this.heard.push(new Uint8Array(data)[0]); },
    close(code) { this.closed=code; },
    serializeAttachment(seat) { this.saved=structuredClone(seat); },
    deserializeAttachment() { return this.saved; }, readyState:1
  });
  let room=new LandRoster(null,true);
  const a=socket(), b=socket(), c=socket();
  const apple=room.join(a,{owner:1,handle:"Apple"},0);
  const tide=room.join(b,{owner:2,handle:"Tidewalker"},0);
  room.join(c,{owner:3,handle:"Third"},0);
  const set=(ws,voice,peers,radius=12)=>room.message(ws,JSON.stringify({voice,peers,radius}),0);
  const pose=(ws,y,t)=>room.message(ws,JSON.stringify([0,y,0,0,0,0,0,100,...VISUAL_LOWS]),t);
  const speak=t=>room.message(a,new Uint8Array(641).fill(7).buffer,t);
  set(a,"talk",[tide.id]);
  speak(0);
  pose(a,0,10); pose(b,1,10); pose(c,1,10);
  speak(50);
  set(b,"listen",[]);
  speak(100);
  assert.deepEqual(b.heard,[]);
  set(b,"listen",[apple.id],4);
  speak(150);
  assert.deepEqual(b.heard,[apple.slot]);
  pose(b,4,200);
  speak(200);
  assert.equal(b.heard.length,1);
  pose(b,3,250);
  speak(250);
  b.bufferedAmount=10000;
  speak(300);
  b.bufferedAmount=0;
  pose(b,2,3200);
  speak(3200);
  assert.equal(b.heard.length,2);
  assert.equal(c.heard.length,0);
  assert.equal(a.heard.length,0);
  // No retained audio or positions across hibernation. Once positions
  // resume, bursts are bounded and a departed listener hears nothing.
  room=new LandRoom({getWebSockets:()=>[a,b]},{}).room;
  speak(3300);
  assert.equal(b.heard.length,2);
  pose(a,0,3400); pose(b,1,3400);
  for (let i=0;i<100;i++) speak(3500);
  assert.equal(b.heard.length,5);
  room.message(b,'{"voice":"leave"}',3600);
  speak(3700);
  const fresh=socket();
  room.join(fresh,{owner:2,handle:"Tidewalker"},3800);
  set(fresh,"listen",[apple.id]);
  pose(fresh,1,3800);
  speak(3900);
  assert.equal(fresh.heard.length,0);
  assert.equal(b.heard.length,5);
  set(a,"listen",[]);
  speak(4000);
  assert.equal(a.closed,4003);
  room=new LandRoster();
  const disabled=socket();
  room.join(disabled,{owner:4,handle:"Guest"},0);
  set(disabled,"listen",[]);
  assert.equal(disabled.closed,4003);
});

test("contract: verified sockets require a fresh proof on admission and renewal", async t => {
  const release = {...catalog.releases[0],rooms:true,roomURL:"wss://rooms.builder.test/room/coast"};
  const scope = roomScope(origin,release);
  const keys = await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},true,["sign","verify"]);
  const privateKey = await crypto.subtle.exportKey("jwk",keys.privateKey);
  const publicKey = await crypto.subtle.exportKey("jwk",keys.publicKey);
  const room = await createVerifiedLandRoom({issuer:origin,release,publicKey});
  const visitor = {subject:randomToken(),handle:"Apple",revision:null};
  const now = Date.now();
  t.mock.method(Date,"now",()=>now);
  class Socket extends EventTarget {
    readyState=1;
    next=Promise.withResolvers();
    send(data) {
      this.last=data==="pong" ? data : JSON.parse(data);
      this.next.resolve(this.last);
    }
    close(code) { this.readyState=3; this.next.resolve(code); this.dispatchEvent(new Event("close")); }
    input(packet) {
      this.next=Promise.withResolvers();
      this.dispatchEvent(new MessageEvent("message",{data:typeof packet==="string" ? packet : JSON.stringify(packet)}));
      return this.next.promise;
    }
  }
  const apple = new Socket(), second = new Socket();
  room.accept(apple);
  assert.equal(apple.last.type,"identify");
  const proof = await signLandIdentity(privateKey,scope,apple.last.challenge,visitor);
  const roster = await apple.input(proof);
  assert.deepEqual(roster.players,[{handle:"Apple",id:roster.self}]);
  room.accept(second);
  assert.equal(await second.input(proof),4004);
  assert.equal(apple.readyState,1);
  Date.now.mock.mockImplementation(()=>now+46000);
  room.sweep();
  assert.equal(apple.last.type,"identify");
  const renewal = await signLandIdentity(privateKey,scope,apple.last.challenge,visitor);
  const verify = await landVerifier(publicKey,origin,release);
  assert.deepEqual(await apple.input(renewal),{type:"renewed"});
  Date.now.mock.mockImplementation(()=>now+61000);
  room.sweep();
  assert.equal(await verify(proof,JSON.parse(proof.claim).nonce),null);
  assert.equal(apple.readyState,1);
  assert.equal(await apple.input("ping"),"pong");
  Date.now.mock.mockImplementation(()=>now+107000);
  room.sweep();
  assert.equal(apple.readyState,3);
});

function pier(enabled = true, combat) {
  const socket = () => ({ send(data) {
    if (data !== "pong" && JSON.parse(data).type === "duel") this.last = JSON.parse(data);
  }, serializeAttachment(seat) { this.saved = structuredClone(seat); }, close(code) { this.closed = code; } });
  const room = new LandRoster(enabled ? arena : null,false,combat), a = socket(), b = socket();
  const apple = room.join(a,{owner:"one",handle:"Apple"},0);
  const tide = room.join(b,{owner:"two",handle:"Tidewalker"},0);
  const send = (ws,msg,t) => room.message(ws,JSON.stringify(msg),t);
  const pose = (ws,t,z,hand=1,wind=false) =>
    send(ws,[0,.067,z,0,0,hand,0,100,...VISUAL_LOWS].with(11,wind ? 33 : 1),t);
  function offer(t) {
    pose(a,t,1); pose(b,t,3);
    send(a,{duel:"challenge",id:tide.id},t);
    return a.last?.id;
  }
  return {room,a,b,apple,tide,pose,send,offer};
}

test("playthrough: a room resolves a consensual duel and reports the same winner", () => {
  const {room,a,b,apple,tide,pose,send,offer} = pier();
  const id = offer(0);
  assert.equal(a.last.phase,"offered");
  assert.equal(b.last.phase,"invited");
  const strike = (input,t) => send(a,{duel:"attack",id,input},t);
  send(a,{duel:"accept",id},10);
  strike("swing",20);
  assert.equal(b.last.phase,"invited");
  send(b,{duel:"accept",id},50);
  assert.equal(a.last.phase,"active");
  assert.equal(b.last.wait,3000);
  pose(a,3000,1); pose(b,3000,3);
  strike("swing",3010);
  strike([0,0,1],3100);
  pose(b,3200,10);
  strike("swing",3250);
  assert.equal(tide.match.hp,100);
  pose(a,3600,1,2);
  strike([1,0,0],3620);
  assert.equal(tide.match.hp,100);
  strike([0,0,1],3800);
  strike([0,0,1],3801);
  assert.equal(b.last.hp,96);
  assert.equal(a.last.opponentHP,b.last.hp);
  pose(b,3900,3);
  strike("bash",3950);
  assert.equal(b.last.hp,90);
  pose(a,4300,1);
  strike("swing",4310);
  assert.equal(b.saved.match.hp,80);
  for (let i=0;i<4;i++) {
    const t=4700+i*1200;
    pose(a,t,1,1,true); pose(b,t,3);
    strike("swing",t+850);
  }
  for (const ws of [a,b]) {
    assert.equal(ws.last.winner,apple.id);
    assert.equal(ws.last.reason,"defeat");
    assert.equal(ws.saved.match,null);
  }
  const again=offer(10000);
  send(b,{duel:"accept",id:again},10020);
  pose(a,14000,1); pose(b,14000,3);
  strike("swing",14001);
  assert.equal(b.last.hp,100);
  room.leave(a);
  assert.equal(b.last.reason,"left");
  assert.equal(b.last.winner,tide.id);
});

test("rule: disabled, declined, expired and out-of-bounds matches cannot score", () => {
  const solo=pier(false);
  solo.offer(0);
  assert.equal(solo.a.closed,4003);
  const {room,a,b,tide,pose,send,offer}=pier();
  let id=offer(0);
  send(b,{duel:"decline",id},1);
  assert.equal(a.last.reason,"declined");
  id=offer(2000);
  send(a,{duel:"cancel",id},2100);
  assert.equal(b.last.reason,"cancelled");
  offer(4000);
  room.sweep(34000);
  assert.equal(a.last.reason,"expired");
  id=offer(35000);
  pose(a,35100,-2);
  send(b,{duel:"accept",id},35110);
  assert.equal(b.last.reason,"arena");
  id=offer(37000);
  send(b,{duel:"accept",id},37001);
  pose(a,38000,-2);
  assert.equal(a.last.outside,true);
  room.sweep(48000);
  assert.equal(b.last.reason,"fled");
  assert.equal(b.last.winner,tide.id);
  id=offer(49000);
  send(b,{duel:"accept",id},49001);
  send(a,{duel:"yield",id},49500);
  assert.equal(b.last.reason,"forfeit");
  id=offer(51000);
  send(b,{duel:"accept",id},51001);
  for (const t of [55000,120000,190000]) for (const ws of [a,b]) room.message(ws,"ping",t);
  room.sweep(235000);
  assert.equal(b.last.reason,"draw");
  assert.equal(b.last.winner,null);
  id=offer(236000);
  send(b,{duel:"accept",id},236001);
  send(a,{duel:"attack",id,input:"swing",damage:100},236100);
  assert.equal(a.closed,4003);
  assert.equal(b.last.reason,"left");
});

test("rule: simultaneous rooms judge the same swings by their own attack delay and damage",()=>{
  const classic=pier(), heavy=pier(true,2);
  for (const {a,b,send,offer,pose} of [classic,heavy]) {
    const id=offer(0);
    send(b,{duel:"accept",id},50);
    pose(a,3100,1); pose(b,3100,3);
    const strike={duel:"attack",id,input:"swing"};
    send(a,strike,3110);
    send(a,strike,3360);
    assert.equal(b.last.hp,a.last.opponentHP);
    assert.equal(b.last.hp,a===classic.a ? 80 : 86);
    pose(a,3800,1,1,true); pose(b,3800,3);
    send(a,strike,4600);
    assert.equal(b.last.hp,a===classic.a ? 60 : 58);
    assert.equal(a.last.opponentHP,b.last.hp);
    send(a,{...strike,primaryCombat:1},5100);
    assert.equal(a.closed,4003);
  }
  assert.throws(()=>pier(true,99),/Unsupported primary combat/);
});

test("rule: the room counts three contacts per combo and resets after a pause, miss or swap",()=>{
  const {a,b,send,offer,pose}=pier(true,3), id=offer(0);
  send(b,{duel:"accept",id},50);
  const strike={duel:"attack",id,input:"swing"};
  pose(a,3100,1,1,true); pose(b,3100,3);
  for (const [now,hp] of [[3950,83],[4050,83],[4450,66],[5550,49],[6050,32],[6600,15]]) {
    if (now===6600) pose(a,6350,1,2);
    pose(a,now,1); pose(b,now,3);
    send(a,strike,now);
    assert.equal(b.last.hp,hp);
    assert.equal(a.last.opponentHP,hp);
  }
  // Allow a compressed delivery once. A second early cut cannot spend
  // the same 100 ms.
  const pair=pier(true,3), duel=pair.offer(0);
  pair.send(pair.b,{duel:"accept",id:duel},50);
  for (const [now,z,hp] of [[3200,3,83],[3600,3,66],[4000,3,66],[4100,3,32],[4700,7,32],[5200,3,15]]) {
    pair.pose(pair.a,now,1); pair.pose(pair.b,now,z);
    pair.send(pair.a,{duel:"attack",id:duel,input:"swing"},now);
    assert.equal(pair.b.last.hp,hp);
  }
  // The first miss cannot bank a spinning finisher on the second contact.
  const miss=pier(true,3), match=miss.offer(0);
  miss.send(miss.b,{duel:"accept",id:match},50);
  for (const [now,z] of [[3200,7],[3700,3],[4200,3]]) {
    miss.pose(miss.a,now,1); miss.pose(miss.b,now,z);
    miss.send(miss.a,{duel:"attack",id:match,input:"swing"},now);
  }
  assert.equal(miss.b.last.hp,66);
});

test("playthrough: close fights take five clean cuts or 25 body shots, with misses and precision counted",()=>{
  const finish=(hand,attacks)=>{
    const {a,b,apple,send,offer,pose}=pier(true,3), id=offer(0);
    send(b,{duel:"accept",id},50);
    for (const [time,input,distance] of attacks) {
      const now=3100+time;
      pose(a,now,1,hand); pose(b,now,distance ?? 3);
      send(a,{duel:"attack",id,input},now);
      if (a.last.phase==="ended") {
        assert.equal(b.last.winner,apple.id);
        return time;
      }
    }
    assert.fail("No defeat");
  };
  const cuts=[0,500,1000,1550,2050,2550].map(t=>[t,"swing"]);
  const rounds=Array.from({length:30},(_,i)=>[i*90,[0,0,1]]);
  assert.equal(finish(1,cuts),2050);
  assert.equal(finish(2,rounds),2160);
  for (const fps of [30,60]) {
    // A full magazine must still reach the target on a frame clock.
    const frames=rounds.map(([t,ray])=>[Math.round(Math.ceil(t*fps/1000)*1000/fps),ray]);
    assert.equal(finish(2,frames),frames[24][0]);
  }
  cuts[0].push(7);
  assert.equal(finish(1,cuts),2550);
  rounds[0][1]=[1,0,0];
  assert.equal(finish(2,rounds),2250);
  const aimed=rounds.map(([t])=>[t,[0,.12,Math.sqrt(1-.12**2)]]);
  assert.equal(finish(2,aimed),1440);
});

for (const combat of [1,2]) test("contract: waking a duel keeps health and requires fresh positions for combat "+combat, () => {
  const {a,b,send,offer,pose}=pier(true,combat);
  const id=offer(0);
  send(b,{duel:"accept",id},50);
  pose(a,3200,1); pose(b,3200,3);
  const swing={duel:"attack",id,input:"swing"};
  send(a,swing,3300);
  for (const ws of [a,b]) {
    ws.readyState=1;
    ws.deserializeAttachment=()=>structuredClone(ws.saved);
  }
  const instance=new LandRoom({getWebSockets:()=>[a,b]}, {}), {room}=instance;
  const headers=new Headers({upgrade:"websocket","x-land-owner":"3","x-land-handle":"Third",
    "x-land-session":"fixture","x-land-arena":JSON.stringify(arena),"x-land-combat":combat===1 ? "2" : "1"});
  assert.equal(instance.fetch({headers}).status,403);
  room.message(a,JSON.stringify(swing),4000);
  assert.equal(room.seats.get(b).match.hp,combat===1 ? 90 : 86);
  for (const [ws,z] of [[a,1],[b,3]])
    room.message(ws,JSON.stringify([0,.067,z,0,0,1,0,100,...VISUAL_LOWS]),4100);
  room.message(a,JSON.stringify(swing),4150);
  assert.equal(b.last.hp,combat===1 ? 80 : 72);
});

test("rule: a room wakes with live seats and drops revoked sessions", async () => {
  const ws = { readyState: 1, deserializeAttachment: () => ({ owner: 1, session: "expired", seen: Date.now(), flags:5 }),
    close(code) { this.closed = code; } };
  const ctx = { getWebSockets: () => [ws], storage: { setAlarm() {} } };
  const room = new LandRoom(ctx, { DB: { prepare: () => ({ bind() {} }), batch: async () => [{ results: [] }] } });
  assert.equal(room.room.seats.size,1);
  assert.equal(room.room.flags,5);
  await room.alarm();
  assert.equal(ws.closed,4004);
  assert.equal(room.room.seats.size,0);
  assert.equal(room.room.flags,0);
});
