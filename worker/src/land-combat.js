// Immutable release policy shared by the SDK installer and the duel authority.
// Missing pins on old releases and sleeping seats always mean revision 1.
// Times use milliseconds. Keep the complete animation within the pose wire's 320 ms.
export const landCombatProfiles = Object.freeze([
  Object.freeze({ version: 1, wind: 80, strike: 30, recover: 112, cooldown: 220, swing: 10, charged: 20 }),
  Object.freeze({ version: 2, wind: 100, strike: 60, recover: 160, cooldown: 320, swing: 14, charged: 28 })
]);

export function landCombat(version = 1) {
  const profile = landCombatProfiles.find(row => row.version === version);
  if (!profile) throw new Error("Unsupported primary combat revision");
  return profile;
}
