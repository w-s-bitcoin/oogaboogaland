// Immutable release policy shared by the SDK installer and the duel authority.
// Missing pins on old releases and sleeping seats always mean revision 1.
// Times use milliseconds. Combo poses encode the cut and phase in the same wire fields.
import "../../src/js/duel-rules.js";
const R = globalThis.BL.duelRules;
export const landCombatProfiles = Object.freeze([
  Object.freeze({ version: 1, wind: 80, strike: 30, recover: 112, cooldown: 220, swing: 10, charged: 20, shot: 4, head: 10, bash: 6 }),
  Object.freeze({ version: 2, wind: 100, strike: 60, recover: 160, cooldown: 320, swing: 14, charged: 28, shot: 4, head: 10, bash: 6 }),
  Object.freeze({ version: 3, wind: 80, strike: 30, recover: 112, cooldown: R.CUT_GAP, combo: R.CUT_WINDOW, ...R.DAMAGE })
]);

export function landCombat(version = 1) {
  const profile = landCombatProfiles.find(row => row.version === version);
  if (!profile) throw new Error("Unsupported primary combat revision");
  return profile;
}
