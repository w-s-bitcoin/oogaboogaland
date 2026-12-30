// Installed only by the local load generator. The fixture Core forwards
// upgrades to /join and has no route to these private measurements.
export function crowdFixture(Base) {
  return class extends Base {
    observe() {
      const motion = this.motion, room = this.live.room;
      const submit = motion.submit, pose = room.pose;
      const tally = this.tally = { submitted: 0, replaced: 0, confirmed: 0 };
      motion.submit = function(world, ws, seat, data, now) {
        tally.submitted++;
        if (this.batches.get(seat.motion.owner)?.has(seat.motion.id)) tally.replaced++;
        return submit.call(this, world, ws, seat, data, now);
      };
      room.pose = function(ws, seat, data, now) {
        tally.confirmed++;
        return pose.call(this, ws, seat, data, now);
      };
    }
    async fetch(request) {
      // Pass plain JSON through Miniflare's fetch bridge. Its generic RPC
      // proxy can retain returned handles until garbage collection.
      if (request.url !== "https://fixture.internal/crowd") return super.fetch(request);
      const status = await this.operate({ action: "status" });
      if (request.method === "POST") {
        const { land, release, revision } = status;
        return Response.json(await this.operate({ land, release, revision, action: "stop" }));
      }
      if (!this.tally && status.players) this.observe();
      if (status.mode === "stop") {
        const { owners } = await this.motion.command({ op: "counts" });
        status.remaining = owners.reduce((sum, row) => sum + row.seats, 0);
      }
      return Response.json({ ...status, ...this.tally });
    }
  };
}
