// Dedicated temporary Worker. A private caller can request one transition,
// never pass a world, fetch a backup, change routes or pick a storage name.
import { DurableObject, WorkerEntrypoint } from "cloudflare:workers";
import { open, seal } from "../land-ops/vault.js";
import { handoff } from "./handoff.js";

const fields = ["stage", "land", "release", "core", "from"];
const actions = ["status", "measure", "drain", "backup", "restore", "verify", "commit", "cancel"];
const check = (ok, reason) => { if (!ok) throw Error(reason); };

function validate(env, input) {
  const plan = env.MOVE;
  check(plan && fields.every(k => plan[k] && input?.[k] === plan[k]) &&
    plan.stage === env.STAGE && plan.land === env.LAND && ["valhodl", "dsb"].includes(plan.land) &&
    /^[0-9a-f]{64}$/.test(plan.release) && /^[0-9a-f]{40}$/.test(plan.core) &&
    actions.includes(input.action) && Object.keys(input).every(k => fields.includes(k) || k === "action" || k === "digest"),
    "Unapproved migration command");
}

const host = (env, side) => ({
  async transfer(op, hash, data) {
    const value = await env.STORES.exchange(side, op, hash, data);
    value?.[Symbol.dispose]?.();
    if (op === "status") check(value.scope === env.STAGE + "/" + env.LAND, "Wrong storage scope");
    return value;
  }
});

// One pending receipt survives a restart. The private bucket holds only
// authenticated ciphertext. The host gates remain authoritative after a crash.
export class MigrationDesk extends DurableObject {
  async command(input) {
    validate(this.env, input);
    const result = await this.ctx.blockConcurrencyWhile(async () => {
      try { return { value: await this.#run(input) }; }
      catch (error) { return { error: error.message }; }
    });
    if (result.error) throw Error(result.error);
    return result.value;
  }

  async #run({ action, from, digest, release }) {
    const env = this.env, storage = this.ctx.storage;
    const discard = async () => {
      const ref = await storage.get("pending");
      if (ref) {
        await env.ARCHIVES.delete([ref.stage, ref.land, ref.id].join("/"));
        await storage.delete("pending");
      }
    };
    const vault = {
      async load(hash) {
        const ref = await storage.get("pending");
        check(ref && ref.generation === hash && ref.release === release, "No matching sealed archive");
        return (await open(env, ref, Date.now())).world;
      },
      async save(hash, snapshot) {
        const old = await storage.get("pending");
        if (old && old.generation === hash && old.expires > Date.now()) {
          await this.load(hash);
          return;
        }
        await discard();
        const ref = await seal(env, Date.now(), { ...env.MOVE, revision: 1 }, { generation: hash, world: snapshot });
        await storage.put("pending", ref);
        await this.load(hash);
      }
    };
    const pair = { core: host(env, "core"), land: host(env, "land") };
    if (action === "drain") {
      // Never take the source offline for a destination that already has a save.
      const target = await pair[from === "core" ? "land" : "core"].transfer("measure");
      check(!target.busy && !target.saved && !target.owners, "Target unavailable or populated");
    }
    const row = await handoff(pair, vault, from, action, digest);
    if (action === "commit" || action === "cancel") await discard();
    return row;
  }
}

export class NativeMigration extends WorkerEntrypoint {
  async command(input) {
    validate(this.env, input);
    check(fields.every(k => this.ctx.props?.[k] === input[k]), "Wrong migration caller");
    const result = await this.env.DESK.getByName(this.env.STAGE + "/" + this.env.LAND).command(input);
    result?.[Symbol.dispose]?.();
    return result;
  }
}

export default { fetch() { return new Response(null, { status: 404 }); } };
