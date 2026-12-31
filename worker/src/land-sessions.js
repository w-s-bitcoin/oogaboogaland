// Separate private bindings for invited visits and reviewed managed rooms.
// Neither caller can select the other's session or appearance policy.
import { WorkerEntrypoint } from "cloudflare:workers";
import { equipmentRecord } from "./equipment-model.js";
import { equipmentWardrobe } from "./equipment-wardrobe.js";
import { accountDecision } from "./open-joining.js";
import { landAppearance, landPilot } from "./land-travel.js";
import { checkLandSessions } from "./land-room.js";
import { releaseDigest } from "./land-binding.js";

export class LandSessions extends WorkerEntrypoint {
  async look(release, owner, session, handle, digest) {
    const pilot = landPilot(this.env);
    if (!pilot || pilot.digest !== release || !pilot.players.includes(owner) ||
        typeof session !== "string" || !/^[a-f0-9]{64}$/.test(session)) return null;
    const row = await this.env.DB.prepare(`SELECT p.id, p.login, p.created_at, e.item, e.version, e.size,
        e.revision, e.declined, e.wardrobe, e.pet_trip FROM players p JOIN sessions s ON s.player_id = p.id
        LEFT JOIN player_equipment e ON e.player_id = p.id
        WHERE p.id = ? AND s.token_hash = ? AND s.expires_at > unixepoch() AND p.banned_at IS NULL`)
      .bind(owner, session).first();
    if (!row || (await accountDecision(this.env, row)).character?.handle !== handle) return null;
    const look = await landAppearance(this.env, row, handle);
    if (!look || look.digest !== digest) return null;
    const { selection, size, wardrobe, trip } = equipmentRecord(row.revision === null ? null : row);
    // Keep only the active companion and the three account-controlled slots.
    const worn = {};
    for (const key of ["mask", "pet", "weapon"]) if (wardrobe?.[key]) worn[key] = wardrobe[key];
    const pet = look.pets && equipmentWardrobe.repositoryPet(JSON.parse(look.pets));
    const active = pet?.item === "custom" ? pet.species || "original" : null;
    return { equipment: { selection, size, wardrobe: Object.keys(worn).length ? worn : null },
      pets: pet ? { format: 1, active, sizes: active ? { [active]: pet.size } : {} } : null,
      movements: look.movements ? JSON.parse(look.movements) : null, away: trip > 0, outfit: null };
  }
}

// The service binding pins the room to one operator-approved package.
// A withdrawn or replaced catalog entry also ends access on the next check.
export class ManagedLandSessions extends WorkerEntrypoint {
  #database() {
    const { stage, land, release, reviewId } = this.ctx.props || {};
    const env = this.env, catalog = env.LAND_TRAVEL_CATALOG;
    const row = catalog?.releases?.find(r => r.id === land);
    if (!stage || stage !== env.ENVIRONMENT || env.LAND_TRAVEL !== "1" || env.BREAKWATER_PILOT ||
        !env.SITE_ORIGIN || catalog?.chamber !== env.SITE_ORIGIN || row?.managed !== true || row.rooms !== true ||
        row.roomURL || !reviewId || row.reviewId !== reviewId || !release || releaseDigest(row) !== release)
      throw Error("Inactive managed land");
    return env.DB;
  }
  check(seats) { return checkLandSessions(this.#database(), seats); }
  looks(seats) {
    return checkLandSessions(this.#database(), seats, row => {
      const { selection, size, wardrobe, trip } = equipmentRecord(row.revision === null ? null : row);
      return { equipment: { selection, size, wardrobe }, away: trip > 0 };
    });
  }
}
