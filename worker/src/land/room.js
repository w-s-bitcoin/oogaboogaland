// The invite-only pilot shares the SDK's membership, replay, pose and action
// paths. Only Core supplies an appearance. No socket attachment survives a visit.
import { LandRoster } from "../land-room.js";

export class Roster extends LandRoster {
  invited = true;

  join(ws, who, now) {
    const seat = super.join(ws, who, now);
    if (seat) {
      this.latest.set(ws, {});
      this.profilePeer(ws, seat);
    }
    return seat;
  }
  profilePeer(ws, seat) {
    this.broadcast(ws, this.latest.get(ws), {
      type: "profile", id: seat.id, digest: seat.digest, appearance: seat.look
    });
  }
  leave(ws, code) {
    if (!this.seats.has(ws)) return;
    super.leave(ws);
    if (code) ws.close(code, "Visit ended");
  }
}
