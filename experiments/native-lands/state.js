// Private operator RPC on the optional native hosts. Nothing here is routed through
// fetch. Each gate belongs to the same Durable Object and transaction as its rows.
const GATE = "native-transfer", OPEN = { phase: "open", last: null };
const GENERATION = "land-backup-generation";
const venues = new Set(["keep:keep:v1", "dsb-rescue:dsb:v1"]);
const MAX_OWNERS = 512;
export const archiveLimit = 2 * 1024 * 1024;
const key = /^[0-9a-f]{64}$/;
const ensure = (ok, message) => { if (!ok) throw Error(message); };
const count = n => Number.isSafeInteger(n) && n >= 0;

export async function fingerprint(snapshot) {
  const bytes = new TextEncoder().encode(JSON.stringify(snapshot));
  ensure(bytes.length <= archiveLimit, "Archive too large");
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, "0")).join("");
}

// Each side runs its own game's real decoder before accepting an archive.
export function decode(kind, env, snapshot, now) {
  const { name, game, accounts, at } = snapshot;
  ensure(count(at) && at <= now && game?.name === name && count(game.at) && game.at <= at &&
    Array.isArray(accounts) && accounts.length <= MAX_OWNERS, "Invalid native checkpoint");
  const instance = kind.create(now, env, name);
  kind.checkTransfer(game.data, accounts);
  let prior = "";
  for (const entry of accounts) {
    const [id, row] = entry;
    ensure(entry.length === 2 && typeof id === "string" && /^account:[1-9]\d*$/.test(id) && count(Number(id.slice(8))) && prior < id &&
      row?.name === name && count(row.at) && row.at <= at, "Invalid account row");
    prior = id;
  }
  if (now - game.at < kind.keepMs)
    ensure(instance.restore(structuredClone(game.data), now, game.at) !== false, "Cannot restore native checkpoint");
  return instance;
}

export async function readRows(storage) {
  const game = await storage.get("game");
  const owners = await storage.list({ prefix: "account:", limit: MAX_OWNERS + 1 });
  ensure(owners.size <= MAX_OWNERS, "Too many owners for a single transfer");
  return { game, accounts: [...owners] };
}

export async function writeRows(tx, snapshot) {
  await tx.put("game", snapshot.game);
  for (let i = 0; i < snapshot.accounts.length; i += 32)
    await tx.put(Object.fromEntries(snapshot.accounts.slice(i, i + 32)));
}

async function clearRows(tx, snapshot) {
  await tx.delete("game");
  for (let i = 0; i < snapshot.accounts.length; i += 32)
    await tx.delete(snapshot.accounts.slice(i, i + 32).map(([id]) => id));
}

export const transferable = (Host, side) => class extends Host {
  async parkedOnWake() {
    if (!venues.has(this.ctx.id?.name)) return false;
    this.gate = await this.ctx.storage.get(GATE) || OPEN;
    if (this.gate.phase === "open" || this.gate.phase === "draining") return false;
    ensure(!this.ctx.getWebSockets().length, "Parked world still has sockets");
    return true;
  }

  // Include already admitted connections and outstanding account lookups in the
  // drain. An erasure during a freeze must retry via Core after the cutover.
  async fetch(request) {
    if (!this.gate) return super.fetch(request);
    if (this.gate.phase !== "open") return new Response("World paused", { status: 503 });
    this.pendingVisits = (this.pendingVisits || 0) + 1;
    try { return await super.fetch(request); }
    finally { this.pendingVisits--; }
  }

  async forgetAccount(name, id) {
    if (!this.gate) return super.forgetAccount(name, id);
    if (this.gate.phase !== "open") return false;
    this.pendingVisits = (this.pendingVisits || 0) + 1;
    try {
      const erased = await super.forgetAccount(name, id);
      // Invalidate the entire previous backup set without keeping a list of
      // erased accounts. Block checkpoints throughout the deletion.
      if (erased && this.budget) await this.ctx.storage.put(GENERATION, crypto.randomUUID());
      return erased;
    }
    finally { this.pendingVisits--; }
  }

  // The dedicated backup reader can only copy the last committed game and
  // ownership rows together. A read never freezes, activates or edits a world.
  async checkpoint(release, revision, metadataOnly) {
    const name = this.ctx.id.name;
    const result = await this.ctx.blockConcurrencyWhile(async () => {
      try {
        ensure(side === "land" && this.budget?.version === release && this.budget.state.revision === revision &&
          this.gate?.phase === "open" && !this.pendingVisits, "Checkpoint unavailable");
        const store = this.ctx.storage;
        const generation = (await store.get(GENERATION) || "initial") + ":" + (this.gate.last || "origin");
        if (metadataOnly) return { generation };
        const rows = await readRows(store);
        ensure(rows.game || !rows.accounts.length, "Incomplete world");
        if (!rows.game) return { generation, world: null };
        const world = { name, at: Date.now(), ...rows };
        await fingerprint(world);
        return { generation, world };
      } catch { return null; }
    });
    ensure(result, "Checkpoint unavailable");
    return result;
  }

  async verifyCheckpoint(release, revision, generation, world) {
    const current = await this.checkpoint(release, revision, true);
    ensure(generation === current.generation, "Backup invalidated");
    if (!world) return { owners: 0, saved: false };
    const now = Date.now();
    ensure(this.kind && world.name === this.ctx.id.name && now - world.game.at < this.kind.keepMs, "Expired world");
    // Restore a detached instance with no bindings or writes to the live game.
    const copy = decode(this.kind, {}, world, now);
    ensure(copy.save() !== null, "Unreadable game");
    return { owners: world.accounts.length, saved: true };
  }

  async summary(...args) {
    if (this.gate && this.gate.phase !== "open") return null;
    return super.summary(...args);
  }

  async alarm() {
    if (this.gate && !["open", "draining"].includes(this.gate.phase)) return;
    return super.alarm();
  }

  // One bounded operation per input gate. A rejected request must not throw out
  // of blockConcurrencyWhile and disconnect a world that's still draining.
  async transfer(op, hash, input) {
    if (!this.gate || !this.env.NATIVE_TRANSFER) throw Error("Native transfer disabled");
    const result = await this.ctx.blockConcurrencyWhile(async () => {
      try { return { value: await this.#move(op, hash, input) }; }
      catch (error) { return { error: error.message }; }
    });
    if (result.error) throw Error(result.error);
    return result.value;
  }

  async #move(op, hash, input) {
    const { phase, last, digest, header } = this.gate;
    const storage = this.ctx.storage, name = this.ctx.id.name, scope = this.env.NATIVE_TRANSFER;
    const busy = !!(this.pendingVisits || this.sockets.size || this.timer || this.working || this.game?.transferBusy?.());
    const report = () => ({ name, side, scope, phase: this.gate.phase, last: this.gate.last,
      digest: this.gate.digest || null, players: this.sockets.size, busy });
    if (op === "status") return report();
    if (op === "measure") {
      const rows = await readRows(storage);
      const bytes = new TextEncoder().encode(JSON.stringify(rows)).length;
      ensure(bytes < archiveLimit, "Archive too large");
      return { ...report(), saved: !!rows.game, owners: rows.accounts.length, bytes };
    }
    const change = async (gate, edit) => {
      await storage.transaction(async tx => {
        if (edit) await edit(tx);
        await tx.put(GATE, gate);
      });
      this.gate = gate;
      return report();
    };
    if (op === "drain" && phase === "open")
      return change({ phase: "draining", last });
    if (op === "cancel" && phase === "draining") return change({ phase: "open", last });
    ensure(!busy && !this.ctx.getWebSockets().length, "Wait for players, saves and matches to drain");
    ensure(this.bind(name), "Wrong game host");
    const rows = await readRows(storage), now = Date.now();
    if (op === "freeze" && phase === "draining") {
      const data = this.game.save();
      ensure(data !== null && (!this.kind.accounts || rows.game), "No persistent world to transfer");
      const header = { api: 1, name, scope, from: side, parent: last, id: crypto.randomUUID(), at: now };
      const snapshot = { ...header, game: { name, at: now, data }, accounts: rows.accounts };
      decode(this.kind, this.env, snapshot, now);
      const digest = await fingerprint(snapshot);
      return change({ phase: "frozen", last, digest, header }, tx => tx.put("game", snapshot.game));
    }
    if (op === "stage" && (phase === "open" || phase === "retired")) {
      ensure(!rows.game && !rows.accounts.length && !this.savedAt && (this.kind.accounts || this.game.save() === null),
        "Target already populated");
      const { api, name: world, scope: origin, from, parent, id, at } = input;
      ensure(api === 1 && world === name && origin === scope && from === (side === "core" ? "land" : "core") &&
        parent === last && (phase === "retired" || !last) && typeof id === "string", "Wrong world, source or generation");
      const next = { api, name, scope, from, parent, id, at };
      const snapshot = { ...next, game: input.game, accounts: input.accounts };
      ensure(key.test(hash) && await fingerprint(snapshot) === hash, "Backup checksum mismatch");
      decode(this.kind, this.env, snapshot, now);
      return change({ phase: "prepared", last, digest: hash, header: next, previous: phase }, tx => writeRows(tx, snapshot));
    }
    ensure(digest && hash === digest && ["frozen", "prepared", "sealed"].includes(phase), "Wrong transfer or phase");
    const snapshot = { ...header, ...rows };
    ensure(await fingerprint(snapshot) === digest, "Stored checkpoint changed");
    if (op === "read") return snapshot;
    if (op === "discard" && phase === "prepared")
      return change({ phase: this.gate.previous, last }, tx => clearRows(tx, snapshot));
    const game = decode(this.kind, this.env, snapshot, now);
    if (op === "seal" && phase === "prepared") return change({ phase: "sealed", last, digest, header });
    if (op === "retire" && phase === "frozen") {
      const done = await change({ phase: "retired", last: hash }, tx => clearRows(tx, snapshot));
      this.game = this.kind.create(now, this.env, name);
      this.stored = false;
      this.savedAt = 0;
      return done;
    }
    if (op === "activate" && phase === "sealed" || op === "cancel" && phase === "frozen") {
      const expiry = snapshot.game.at + this.kind.keepMs;
      const done = await change({ phase: "open", last: op === "activate" ? digest : last }, async tx => {
        if (Number.isFinite(expiry)) await tx.setAlarm(expiry);
      });
      this.game = game;
      this.savedAt = snapshot.game.at;
      this.stored = true;
      this.sweeping = Number.isFinite(expiry);
      this.alarmAt = this.sweeping ? expiry : 0;
      return done;
    }
    throw Error("Invalid native transfer transition");
  }
};
