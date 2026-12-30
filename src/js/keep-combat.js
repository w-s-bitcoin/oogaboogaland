// Valhodl's native combat profile. The yard, halls and other players use the same
// weapon at a given level, independent of the visiting Ooga's default primary.
(() => {
  "use strict";
  const BL = window.BL, KM = BL.keepModels, LEVEL_MAX = 3;
  const HOLD = { rest: { x: 0.95, z: 0 }, carry: { x: 0.95, z: 0 }, swing: "back" };
  // A loadup (the wand's, the top maul's and sword's) fires as it is let go, at full power once held `LOAD_FULL` s from
  // the press (`drawInUpdate`); the top maul's is its slam then (crew.js `loadSlam`, counted from its going over to
  // the cast, crew.js `LOAD_CAST` s after the press).
  const LOAD_FULL = 1, MAUL_SLAM_AT = LOAD_FULL - 0.25;
  // How each is swung: the sword and the maul in their combo of cuts by turns (crew.js `COMBO`), the wand as a spell
  // (crew.js `SPELL`), the two dice thrown as a spell's cast is.
  const SWINGS = { sword: "combo", wand: "spell", axe: "combo", die: "cast", cdie: "cast" };
  // How many moves of its chain a weapon swings at each level (crew.js `steps`): three strikes at levels 1 and 2, and at
  // level 3 a fourth, its chain's last (the sword's and the wand's charge, the maul's slam).
  // Level 2 changes only its damage and its look (`bladeUpdate`). The wand's loadup, a held strike, is apart from the
  // chain and comes at every level.
  const MOVES = { sword: [3, 3, 4], axe: [3, 3, 4], wand: [3, 3, 4] };
  const stepsAt = (id, level) => MOVES[id] ? MOVES[id][Math.min(Math.max(level, 1), MOVES[id].length) - 1] : 0;
  // At level 1 the chain, once done, waits this many seconds before it can be swung again.
  const LEVEL1_PAUSE = 1;
  // A damage as the land writes it: a half as ½.
  const damageText = (d) => d === 0.5 ? "½" : String(d);
  // A weapon's levels (`levels` on a ware, kept by the purse): each blow of it does `power` times its damage at each
  // level, and raising it from a level costs `cost` times its price. A level may also open the next move of its chain (`MOVES`).
  const LEVELS = { max: LEVEL_MAX, power: [1, 2, 8], cost: [1, 3] };
  // The model a weapon wears: the sword at its highest level is the frost blade (keep-models.js `keepWeapon("sword4")`),
  // in the hand, on the selector and in the merchant's menu, with flames off its edge and fire for its swoosh; at level
  // 2 it is the same blade in grey and black with no flames or embers of its own, its swoosh fire too (`keepWeapon("sword2")`).
  const skinAt = (id, level) => id !== "sword" ? id : level >= LEVELS.max ? "sword4" : level === 2 ? "sword2" : id;
  /** How weapon `id` is held and swung at level `level` by an Ooga `h` tall (crew.js `setClub`'s club): the visitor's own
   *  (`arm`) and another player's (`remoteArms`) alike. */
  const armSpec = (id, level, h) => {
    const skin = skinAt(id, level);
    return { geometry: KM.heldWeapon(skin, h), rest: HOLD.rest, carry: HOLD.carry, swing: skin === "sword4" ? "frost" : id === "wand" && level >= 2 ? "volley" : SWINGS[id] || HOLD.swing,
      steps: stepsAt(id, level), pause: MOVES[id] && level === 1 ? LEVEL1_PAUSE : 0, loadCast: (id === "axe" || id === "sword") && level >= LEVELS.max, loadSlam: id === "axe" && level >= LEVELS.max ? MAUL_SLAM_AT : 0, loadSky: id === "sword" && level >= LEVELS.max, skin };
  };
  /** The damage a blow of ware `w` does at the level it stands at. */
  const damageOf = (w, level) => w.damage * (w.levels ? LEVELS.power[level - 1] : 1);
  // The visitor's own blows (crew.js `onSwing`): a moment after the swing starts, as its blade comes round, every
  // enemy before the driven Ooga within its weapon's reach takes the weapon's damage, more for a charged blow.
  // A sword's three cuts (crew.js `COMBO`, the step the crew names) each land their own way: the cross slash as any
  // blow, the backhand sweep wide to both sides, the spin later, further out, twice as hard and knocking back.
  const HIT_AFTER = 0.16, HIT_ARC = 1.05;
  const CUTS = [
    { after: 0.15, arc: 1.05, reach: 0, hard: 1, push: 1, tilt: -0.75 },
    { after: 0.16, arc: 1.75, reach: 0, hard: 1, push: 1, tilt: 0.12 },
    { after: 0.4, arc: 4, reach: 0.2, hard: 2, push: 2.2, tilt: 0, spin: Math.PI * 2, life: 1, lead: 0.16 },
    { after: 0.88, arc: 0, reach: 0, hard: 2, push: 0, tilt: Math.PI / 2, slam: true },
  ];
  for (const cut of CUTS) Object.freeze(cut);
  Object.freeze(CUTS);
  BL.keepCombat = Object.freeze({ id: "valhodl", version: 1, LEVELS, LOAD_FULL, SWINGS, stepsAt, skinAt,
    armSpec, damageText, damageOf, CUTS, HIT_AFTER, HIT_ARC });
})();
