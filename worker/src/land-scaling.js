// Both pools use the island placement rule. Allocate a new object only
// when every live object has reached the split band. Socket homes never
// move live sockets. A movement owner can hand off a resting player.
import { place, SPLIT } from "./partition-policy.js";
import { landMaxSeats } from "./land-wire.js";

export const homeSize = 8;
export const target = Math.ceil(homeSize * SPLIT) - 1;
export function landScale(env) {
  if (env.LAND_MULTIPLAYER !== "elastic-v1") return null;
  const seats = Number(env.LAND_SEATS);
  if (!env.LAND_HOMES || !Number.isInteger(seats) || seats < 1 || seats > landMaxSeats)
    throw Error("Invalid land scaling profile");
  return { seats, count: Math.ceil(seats / homeSize), place: assign };
}

function assign(pool, hints) {
  const active = pool.filter(p => p.seats);
  if (!active.some(p => p.seats < target)) {
    const spare = pool.find(p => !p.seats);
    if (spare) return spare.owner;
  }
  return place(active, hints, homeSize);
}
