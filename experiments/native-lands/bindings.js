import { WorkerEntrypoint } from "cloudflare:workers";
import { savedProgress } from "../../worker/src/keep-progress.js";
import { record, board } from "../../worker/src/shipwars.js";
import { rescue } from "../../worker/src/games/dsb-rescue.js";
import { nativeAsset } from "./gateway.js";
import { checkLandSessions } from "../../worker/src/land-room.js";
import { roomBinding } from "../../worker/src/land-binding.js";

export const withLands = core => ({
  ...core,
  fetch(request, env, ctx) {
    if (new URL(request.url).pathname.startsWith("/api/native-lands/")) return nativeAsset(request, env);
    return core.fetch(request, env, ctx);
  }
});

// Private RPC entry points. Each service gets exactly one, with no database binding.
// Bind this entry point only to the operator. Never bind it to a land.
export class LandOperations extends WorkerEntrypoint {
  async command(input) {
    const id = input?.land;
    if (typeof id !== "string" || !/^[a-z0-9-]{1,48}$/.test(id)) throw Error("Invalid land");
    const env = this.env;
    const venue = id === "valhodl" ? "keep:keep:v1" : id === "dsb" ? "dsb-rescue:dsb:v1" : null;
    const key = id.toUpperCase();
    if (!venue && !env.LAND_TRAVEL_CATALOG?.releases.some(row => row.id === id && row.managed === true))
      throw Error("Unknown managed land");
    const ns = env[venue ? key + "_GAMES" : roomBinding(id)];
    if (!ns) throw Error("Missing land service");
    const result = await ns.getByName(venue || id).operate(input);
    if (result.land !== id) throw Error("Mismatched land service");
    return { ...result, routed: venue ? env[key + "_CUTOVER"] === venue : env.LAND_TRAVEL === "1" };
  }
  // An unreachable destination must not hold up its siblings' reports.
  async health(land) {
    let timer;
    try {
      return await Promise.race([this.command({ action: "status", land }), new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error("No response")), 2500);
      })]);
    } catch {
      return { land, available: false, admitting: false, reason: "unreachable" };
    } finally { clearTimeout(timer); }
  }
}

export class LandSessions extends WorkerEntrypoint {
  check(seats) { return checkLandSessions(this.env.DB, seats); }
}

export class ValhodlRecords extends WorkerEntrypoint {
  progress(id) {
    if (!Number.isSafeInteger(id) || id <= 0) throw Error("Missing account");
    return savedProgress(this.env.DB, id);
  }
  board() { return board(this.env.DB); }
  record(result) {
    if (!Array.isArray(result?.captains) || result.captains.length > 8) return false;
    return record(this.env.DB, result);
  }
}

export class RescueAdmission extends WorkerEntrypoint {
  admit(id, hash) {
    if (!Number.isSafeInteger(id) || id <= 0 || typeof hash !== "string" || !hash || hash.length > 128) return false;
    return rescue.admit(this.env, id, hash);
  }
}
