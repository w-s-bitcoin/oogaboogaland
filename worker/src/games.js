// The games the Worker hosts itself (game-host.js), by the name a page asks for (`/game/<kind>/<venue>`): each kind's
// rules (`create`), the venues it may be played at, how its pages' messages are read (`parse`, false to close the socket,
// null to ignore the message) and limited (`buckets`, by `bucketOf` a message's `t`), how many sockets an instance takes
// and how long a message may be (`limits`), and how often it steps and sends its whole state (`tickMs`, `stateEvery`).
// Only these names reach an object, so no page makes an instance: one object per kind and venue, named
// `<kind>:<venue>:v<version>`. A new version starts fresh objects, which is also how one moves: a Durable Object stays
// where it was first made.
import { ghostHunt } from "./games/ghost-hunt.js"; // HALLOWEEN
import { island } from "./games/island.js";
import { keep } from "./games/keep.js";
import { poker } from "./games/poker.js";
import { blackjack } from "./games/blackjack.js";

import { slots } from "./games/slots.js";
import { rescue } from "./games/dsb-rescue.js";

export const GAME_KINDS = new Map([[island.id, island], [keep.id, keep], [poker.id, poker], [blackjack.id, blackjack], [rescue.id, rescue], [slots.id, slots]]);
GAME_KINDS.set(ghostHunt.id, ghostHunt); // HALLOWEEN

// A binding alone cannot cut a venue over to empty storage. The operator must
// confirm its exact name after state transfer. A missing target stays offline,
// including for account erasure, so two copies can never take writes on failover.
export function gameNamespace(env, name) {
  if (name.startsWith("keep:") && env.VALHODL_CUTOVER)
    return env.VALHODL_CUTOVER === name ? env.VALHODL_GAMES : null;
  if (name.startsWith("dsb-rescue:") && env.DSB_CUTOVER)
    return env.DSB_CUTOVER === name ? env.DSB_GAMES : null;
  return env.GAMES;
}

/** The object name for `kind` at `venue`, or "" when the Worker hosts no such game. */
export const gameName = (kind, venue, env) => {
  const k = GAME_KINDS.get(kind);
  return k && (!env || !k.enabled || k.enabled(env)) && k.venues.includes(venue) ? `${kind}:${venue}:v${k.version}` : "";
};

/** The kind an object name stands for, or null. */
export const kindOf = (name) => {
  const [kind, venue, version, rest] = String(name).split(":");
  const k = GAME_KINDS.get(kind);
  return k && rest === undefined && (k.venues.includes(venue) || k.retiredVenues?.includes(venue)) && version === `v${k.version}` ? k : null;
};
