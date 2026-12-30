// Only imported by the offline rehearsal. No fixture operations on the actual
// Core or land entry points. Exercise real commands, records and wake logic.
import { decode, fingerprint, readRows, writeRows } from "./state.js";

export const rehearsal = Host => class extends Host {
  // Preserve the actual rejection across Miniflare's Node RPC proxy. Its
  // asynchronous error path currently replaces it with a type-header assertion.
  async transferResult(...args) {
    try { return { value: await this.transfer(...args) }; }
    catch (error) { return { error: error.message }; }
  }

  async recover(snapshot, hash) {
    const { game, accounts, ...header } = snapshot;
    if (this.gate?.phase !== "open" || this.gate.last || this.stored || header.api !== 1 ||
        header.scope !== "rehearsal" || header.name !== this.ctx.id.name || !this.bind(header.name) ||
        await fingerprint(snapshot) !== hash) throw Error("Expected a matching isolated recovery store");
    decode(this.kind, this.env, snapshot, Date.now());
    await this.ctx.storage.transaction(async tx => {
      if ((await tx.list({ limit: 1 })).size) throw Error("Recovery requires empty storage");
      await writeRows(tx, { game, accounts });
    });
    const restored = await readRows(this.ctx.storage);
    if (await fingerprint({ ...header, ...restored }) !== hash) throw Error("Recovery readback failed");
    return hash;
  }

  async populate(absentMs = 0) {
    if (this.gate?.phase !== "open" || this.gate.last || this.stored || !this.bind(this.ctx.id.name))
      throw Error("Choose a new empty rehearsal");
    const now = Date.now() - absentMs, people = [73, 81].map(id => ({ id, login: "test" + id }));
    for (const p of people) {
      this.game.join(p, now);
      const send = raw => this.game.message(p, this.kind.parse(raw), now);
      if (this.kind.id === "keep") {
        send({ t: "ship", k: "row", x: p.id, z: 0, yaw: 1, v: 0, hp: 3, sink: -1, helm: true });
        send({ t: "ship", k: "small", x: p.id, z: 10, yaw: 0, v: 0, hp: 7, sink: -1, helm: true });
        send({ t: "hit", r: 0, n: 1, mine: 1 });
      } else {
        const slot = p.id === 73 ? 0 : 1, stray = this.game.save().sim.dogs[slot];
        send({ t: "adopt", name: slot ? "Rain" : "Sun", sequence: 1, breed: stray[2], stray: [slot, stray[0]] });
        const dog = this.game.stateFor(p, now).owner.dog.id;
        send({ t: "pose", dog, zone: "dsb-outside", pose: { sequence: 1, x: 2, y: 0, z: 3, yaw: 0, activity: "poop" } });
      }
      this.game.leave(p, now);
    }
    if (!await this.save(now)) throw Error("Local checkpoint failed");
    return this.inspectWorld();
  }

  async change() {
    if (this.gate.phase !== "open" || !this.stored) throw Error("Not writable");
    if (this.kind.accounts) return this.forgetAccount(this.ctx.id.name, 73);
    const p = { id: 73, login: "test73" }, now = Date.now();
    this.game.join(p, now);
    this.game.message(p, this.kind.parse({ t: "ship", k: "row", off: 1 }), now);
    this.game.leave(p, now);
    return this.save(now);
  }

  async lobby() {
    if (!this.bind("keep:keep:v1")) throw Error("Wrong venue");
    return this.game.debug.sw.join(42, -1, "Test");
  }

  async inspectWorld() {
    const state = await this.ctx.storage.get("game");
    if (!state) return { empty: true };
    if (this.gate.phase !== "open") return { parked: true };
    if (this.kind.id === "keep") {
      const ships = this.game.state().ships, saved = JSON.parse(this.game.save());
      return { boats: ships.filter(row => row[1] === "row").length, ships: ships.length,
        hulls: ships.map(row => row[6]), raiders: saved?.sea?.length || 0 };
    }
    const owners = await this.ctx.storage.list({ prefix: "account:" });
    const { sim } = this.game.save();
    return { strays: sim.dogs.length, piles: sim.piles.length, adopted: sim.dogs.filter(d => !d[3]).length,
      owners: owners.size, companions: [...owners.values()].filter(r => r.dog).length };
  }
};
