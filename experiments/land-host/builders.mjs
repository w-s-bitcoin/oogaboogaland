// Private operator ledger. Never serve this directory or accept a builder's
// instructions as an operator command. Only submission.json crosses that line.
import { mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { releaseDigest } from "../../worker/src/land-binding.js";
import { reading } from "../land-ops/meter.mjs";
import { digest } from "../player-sdk/package.mjs";
import { appCredentials, inspectLand, newer, stableTag } from "./lands-app.mjs";
import { reviews, reviewKey, reviewedLand, stageReview } from "./review.mjs";

const features = ["rooms", "voice", "duels", "shell", "stream"];
const positive = n => Number.isSafeInteger(n) && n > 0;
function requireThat(ok, reason) {
  if (!ok) throw Error(reason);
}
function permissions(manifest, grants) {
  requireThat(Array.isArray(grants) && grants.every(k => features.includes(k)), "Choose explicit room grants");
  const has = k => grants.includes(k);
  requireThat((!has("rooms") || manifest.multiplayer) &&
    (!has("voice") || has("rooms") && manifest.proximityVoice) &&
    (!has("duels") || has("rooms") && manifest.duelArena) &&
    (!has("stream") || has("rooms") && has("shell") && manifest.gameplayBroadcast), "Unsupported room grants");
  return Object.fromEntries(features.filter(has).map(k => [k, true]));
}

export class BuilderDesk {
  constructor(stage, root = reviews, fixture) {
    requireThat(["local","staging","production"].includes(stage), "Choose a builder environment");
    requireThat(!fixture || stage === "local", "Fixtures require local hosting");
    this.stage = stage;
    this.root = root;
    this.fixture = fixture;
    mkdirSync(root, { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(join(root, stage + "-builders.sqlite"));
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS builders (
        land TEXT PRIMARY KEY, pin TEXT NOT NULL, suspended INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS submissions (
        id TEXT PRIMARY KEY, land TEXT NOT NULL, tag TEXT NOT NULL, sha TEXT NOT NULL,
        source TEXT NOT NULL, state TEXT NOT NULL, grants TEXT, UNIQUE(land,tag));
      CREATE TABLE IF NOT EXISTS payments (
        land TEXT NOT NULL, month TEXT NOT NULL, receipt TEXT UNIQUE NOT NULL,
        cents INTEGER NOT NULL, ceiling INTEGER NOT NULL, PRIMARY KEY(land,month));
    `);
  }
  close() { this.db.close(); }
  async inspect(pin, tag, known) {
    const app = this.fixture?.app || await appCredentials();
    requireThat(!pin.appId || pin.appId === app.appId, "App changed since onboarding");
    return inspectLand({ ...pin, ...app, tag, latest: !!known, known }, this.fixture?.request);
  }
  // A trusted operator chooses these numeric IDs after checking the invitation.
  async enroll({ land, repository, ownerId, repositoryId, installationId }) {
    requireThat(typeof land === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(land) &&
      land.length <= 48 && !land.startsWith("world-") && !["valhodl","dsb"].includes(land) &&
      positive(installationId) && positive(repositoryId), "Check the invited land and installation IDs");
    const { builder } = await this.inspect({ repository, ownerId, repositoryId, installationId });
    this.db.prepare("INSERT INTO builders (land,pin) VALUES (?,?)").run(land, JSON.stringify(builder));
    return { land, ...builder };
  }
  pin(land) {
    const row = this.db.prepare("SELECT pin FROM builders WHERE land=? AND suspended=0").get(land);
    requireThat(row, "Builder is not approved");
    return JSON.parse(row.pin);
  }
  activeLands() {
    return this.db.prepare("SELECT land FROM builders WHERE suspended=0 ORDER BY land").all().map(row => row.land);
  }
  async candidate(land, tag, known) {
    requireThat(known || typeof tag === "string" && tag, "Missing tag");
    const pin = this.pin(land);
    const candidate = await this.inspect(pin, tag, known);
    this.pin(land);
    if (candidate.existing) return candidate;
    requireThat(candidate.receipt.land === land, "Unexpected land ID");
    if (this.stage === "production") requireThat(candidate.receipt.prerelease === false, "Use a stable release");
    if (this.stage === "local") candidate.receipt.simulated = true;
    return candidate;
  }
  // An existing tag is immutable, including a rejection or withdrawal.
  async scan(land) {
    const candidate = await this.candidate(land, undefined, (identity, sha256) => {
      const { tag } = identity;
      newer(tag);
      const old = this.db.prepare("SELECT id,state FROM submissions WHERE land=? AND tag=?").get(land, tag);
      if (old) {
        const receipt = { ...identity, land, sha256 };
        if (this.stage === "local") receipt.simulated = true;
        requireThat(reviewKey(receipt) === old.id, "Published tag or asset changed");
        return { land, tag, reviewId: old.id, state: old.state };
      }
      for (const row of this.db.prepare("SELECT tag FROM submissions WHERE land=?").iterate(land))
        if (stableTag.test(row.tag)) requireThat(newer(tag, row.tag), "Older release requires manual review");
    });
    return candidate.existing || this.queue(candidate);
  }
  async submit(request) {
    const { land, tag, repository, commit, sha256 } = request;
    requireThat(Object.keys(request).length === 5 && this.pin(land).repository === repository,
      "Unexpected submission or repository");
    const candidate = await this.candidate(land, tag);
    requireThat(candidate.receipt.commit === commit && candidate.receipt.sha256 === sha256, "Submission changed");
    return this.queue(candidate);
  }
  queue(candidate) {
    const { land, tag, sha256, commit } = candidate.receipt;
    const reviewId = stageReview(candidate, this.root);
    this.db.prepare("INSERT INTO submissions (id,land,tag,sha,source,state) VALUES (?,?,?,?,?,'pending')")
      .run(reviewId, land, tag, sha256, commit);
    return { reviewId, ...candidate.receipt, state: "pending" };
  }
  change(id, from, state, grants = null) {
    const result = this.db.prepare("UPDATE submissions SET state=?, grants=? WHERE id=? AND state=?")
      .run(state, grants, id, from);
    requireThat(result.changes === 1, "Review is no longer " + from);
    return { reviewId: id, state };
  }
  async approve(id, grants) {
    const row = this.db.prepare("SELECT * FROM submissions WHERE id=? AND state='pending'").get(id);
    requireThat(row, "Expected a pending submission");
    // Re-read the tag and asset, including installation and release IDs, after human review.
    const candidate = await this.candidate(row.land, row.tag);
    requireThat(stageReview(candidate, this.root) === id, "Release changed during review");
    const { manifest } = reviewedLand(id, { root: this.root, accounts: this.stage !== "local" });
    const allowed = permissions(manifest, grants);
    const policy = { allowed, slug: manifest.slug || manifest.id, arena: allowed.duels ? manifest.duelArena : null };
    this.change(id, "pending", "approved", JSON.stringify(policy));
    return this.registration(id);
  }
  latest(land) {
    // Never fall back silently when the most recent approval was withdrawn.
    const row = this.db.prepare("SELECT id FROM submissions WHERE land=? AND state IN ('approved','revoked') ORDER BY rowid DESC LIMIT 1").get(land);
    requireThat(row, "No approved release for " + land);
    return this.registration(row.id);
  }
  registration(id) {
    const row = this.db.prepare("SELECT * FROM submissions WHERE id=? AND state='approved'").get(id);
    requireThat(row, "Release is not approved");
    const { repository } = this.pin(row.land);
    return { id: row.land, repository, reviewId: id, ...JSON.parse(row.grants).allowed };
  }
  reject(id) { return this.change(id, "pending", "rejected"); }
  revoke(id) { return this.change(id, "approved", "revoked"); }
  suspend(land) {
    requireThat(this.db.prepare("UPDATE builders SET suspended=1 WHERE land=?").run(land).changes, "Unknown land");
    return { land, suspended: true };
  }
  // Safe to regenerate after a lost reply. Only the corresponding deployed
  // game can be stopped. Keep a new release running when withdrawing an old one.
  withdrawal({ stage, land, reviewId, release, revision }) {
    const row = this.db.prepare("SELECT s.state,b.suspended FROM submissions s JOIN builders b ON b.land=s.land WHERE s.id=? AND s.land=?")
      .get(reviewId, land);
    requireThat(this.stage === stage && row && (row.suspended || row.state === "revoked"), "No matching withdrawal");
    return { stage, land, release, revision, action: row.suspended ? "stop" : "revoke", version: release };
  }
  // A receipt is entered only after settlement by the operator. No payment
  // details, player identifiers or builder-supplied payment assertions.
  payment({ land, month, reference, cents, reserveMicros }, now = Date.now()) {
    this.pin(land);
    const current = new Date(now).toISOString().slice(0, 7);
    requireThat(month === current && typeof reference === "string" && /^[\w.-]{8,128}$/.test(reference),
      "Expected a current settled receipt");
    const prior = this.db.prepare("SELECT 1 FROM payments WHERE land=? LIMIT 1").get(land);
    requireThat(cents === (prior ? 2900 : 1900), "Wrong monthly rate");
    const price = cents * 10000;
    requireThat(positive(reserveMicros) && reserveMicros >= price / 5 && reserveMicros < price,
      "Reserve at least 20% for unmetered costs and reporting delay");
    const ceiling = price - reserveMicros;
    this.db.prepare("INSERT INTO payments VALUES (?,?,?,?,?)").run(land, month, digest(reference), cents, ceiling);
    return { land, month, cents, ceiling };
  }
  // This command goes only to the private manager. It cannot change routing,
  // lift an emergency stop, forgive prior spend or grant a different release.
  async hosting(status, catalog, counters) {
    const { land, release, reviewId, stage } = status;
    requireThat(this.stage === stage && !!reviewId, "Wrong environment or review");
    const grant = this.registration(reviewId);
    const matches = catalog.releases.filter(r => r.id === land);
    const [row] = matches;
    const source = this.db.prepare("SELECT source,grants FROM submissions WHERE id=?").get(reviewId);
    const policy = JSON.parse(source.grants);
    requireThat(matches.length === 1 && row.managed === true && !row.roomURL && grant.id === land &&
      (row.slug || row.id) === policy.slug && JSON.stringify(row.duels ?? null) === JSON.stringify(policy.arena) &&
      row.repository === grant.repository && row.reviewId === reviewId && row.commit === source.source &&
      releaseDigest(row) === release && features.every(k => !!row[k] === !!grant[k]), "Catalog differs from approval");
    const meter = reading(status, counters);
    const paid = this.db.prepare("SELECT ceiling FROM payments WHERE land=? AND month=?").get(land, meter.month);
    requireThat(paid, "No settled builder subscription this month");
    await this.inspect(this.pin(land));
    this.registration(reviewId);
    return { ...meter, action: "hosting", reviewId, ceiling: paid.ceiling };
  }
  status(land) {
    const builder = this.db.prepare("SELECT * FROM builders WHERE land=?").get(land);
    requireThat(builder, "Unknown land");
    return { ...JSON.parse(builder.pin), suspended: !!builder.suspended,
      releases: this.db.prepare("SELECT id,tag,source,state FROM submissions WHERE land=? ORDER BY rowid DESC LIMIT 20").all(land),
      latest: this.db.prepare("SELECT month,cents,ceiling FROM payments WHERE land=? ORDER BY month DESC LIMIT 1").get(land) };
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [stage, action, arg, ...extra] = process.argv.slice(2);
  const read = file => JSON.parse(readFileSync(file, "utf8"));
  const desk = new BuilderDesk(stage);
  try {
    let result;
    if (action === "enroll" || action === "submit" || action === "payment") result = await desk[action](read(arg));
    else if (action === "approve") result = await desk.approve(arg, extra);
    else if (action === "hosting") result = await desk.hosting(read(arg), read(extra[0]), read(extra[1]));
    else if (action === "withdrawal") result = desk.withdrawal(read(arg));
    else if (["status","registration","reject","revoke","suspend"].includes(action)) result = desk[action](arg);
    else throw Error("Choose a builder operation");
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    console.error(error.message.includes("://") ? "Builder operation failed" : error.message);
    process.exitCode = 1;
  } finally { desk.close(); }
}
