// Contract: the sign-in callback, /api/me and travel agree on the owner.
// Only the identity provider and rate limiter are local stand-ins.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { memoryD1 } from "./cloudflare-host.mjs";
import { routeFixture } from "./routes.mjs";
import { randomToken } from "../src/crypto.js";
import { appearances } from "../src/appearance-revisions.js";

const origin = "https://site.test";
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
  const { worker } = routeFixture({ fetcher: async url => {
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
