import { WorkerEntrypoint } from "cloudflare:workers";
import { savedProgress } from "../../worker/src/keep-progress.js";
import { record, board } from "../../worker/src/shipwars.js";
import { rescue } from "../../worker/src/games/dsb-rescue.js";
import { nativeAsset } from "./gateway.js";

export const withLands = core => ({
  ...core,
  fetch(request, env, ctx) {
    if (new URL(request.url).pathname.startsWith("/api/native-lands/")) return nativeAsset(request, env);
    return core.fetch(request, env, ctx);
  }
});

// Private RPC entry points. Each service gets exactly one, with no database binding.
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
