// Both pools use the island placement rule. Allocate a new object only
// when every live object has reached the split band. Socket homes never
// move live sockets. A movement owner can hand off a resting player.
import { place, SPLIT } from "./partition-policy.js";
import { landMaxSeats } from "./land-wire.js";

export const homeSize = 8;
export const target = Math.ceil(homeSize * SPLIT) - 1;
// The wider roster is only for loopback load generators. It requires a
// different handshake so the regular chamber can never enter that room.
export function rosterSize(platform) {
  return platform === "elastic-v1" ? landMaxSeats : platform === "crowd-local" ? 128 : 0;
}
export function landScale(env) {
  const roster = rosterSize(env.LAND_MULTIPLAYER);
  if (!roster) return null;
  const seats = Number(env.LAND_SEATS);
  if (!env.LAND_HOMES || !Number.isInteger(seats) || seats < 1 || seats > roster)
    throw Error("Invalid land scaling profile");
  return { seats, roster, count: Math.ceil(seats / homeSize), place: assign };
}

function assign(pool, hints) {
  const active = pool.filter(p => p.seats);
  if (!active.some(p => p.seats < target)) {
    const spare = pool.find(p => !p.seats);
    if (spare) return spare.owner;
  }
  return place(active, hints, homeSize);
}
