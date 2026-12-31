// Temporary, private Core capability. The operator cannot select arbitrary
// names, bindings or releases. Neither land receives this service binding.
import { WorkerEntrypoint } from "cloudflare:workers";

export class MigrationStores extends WorkerEntrypoint {
  async exchange(side, op, hash, input) {
    const env = this.env, permit = env.NATIVE_MOVE, props = this.ctx.props;
    if (!permit || !["valhodl", "dsb"].includes(permit.land) || !["land", "core"].includes(side) ||
        !["land", "core"].includes(permit.from) || !["local", "staging", "production"].includes(permit.stage) ||
        permit.stage !== env.ENVIRONMENT || permit.stage + "/" + permit.land !== env.NATIVE_TRANSFER ||
        !["stage", "land", "release", "core", "from"].every(k => permit[k] && props?.[k] === permit[k]))
      throw Error("Wrong migration binding");
    const name = permit.land === "valhodl" ? "keep:keep:v1" : "dsb-rescue:dsb:v1";
    const key = permit.land.toUpperCase(), route = env[key + "_CUTOVER"];
    if (permit.from === "core" ? !!route : route !== name) throw Error("Wrong migration route");
    const mutations = side === permit.from ? ["drain", "freeze", "cancel", "retire"] :
      ["stage", "seal", "discard", "activate"];
    if (!["status", "measure", "read"].includes(op) && !mutations.includes(op))
      throw Error("Wrong migration direction");
    const game = env[key + "_GAMES"].getByName(name);
    const status = await game.operate({ action: "status" });
    status?.[Symbol.dispose]?.();
    if (status.land !== permit.land || status.release !== permit.release) throw Error("Land release changed");
    const host = side === "core" ? env.GAMES.getByName(name) : game;
    const result = await host.transfer(op, hash, input);
    result?.[Symbol.dispose]?.();
    return result;
  }
}
