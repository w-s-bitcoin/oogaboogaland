// Installed only by the local load generator. The fixture Core forwards
// upgrades to /join and has no route to these private measurements.
export function crowdFixture(Base) {
  return class extends Base {
    async failure(kind) {
      if (kind === "home" || kind === "all") {
        const homes = [...this.homes.homes.values()].slice(0, kind === "home" ? 1 : Infinity);
        const count = homes.reduce((sum, home) => sum + home.clients.size, 0);
        await Promise.all(homes.map(home => this.env.LAND_HOMES.getByName("land-home-" + home.index).shutdown()));
        return { count };
      }
      if (kind === "writer") {
        // Fail input on just one owner. Directory and release RPCs stay real.
        const motion = this.motion, env = motion.env;
        const owner = this.sockets.values().next().value.motion.owner;
        const count = [...this.sockets.values()].filter(s => s.motion.owner === owner).length;
        motion.env = { ...env, MOVEMENT_OWNERS: { getByName(name) {
          if (name === "land-owner-" + owner) throw Error("Fixture writer outage");
          return env.MOVEMENT_OWNERS.getByName(name);
        } } };
        this.restore = () => { motion.env = env; };
        return { count };
      }
      if (kind === "restore") this.restore();
      const { owners } = await this.motion.command({ op: "counts" });
      return { writers: owners.reduce((sum, row) => sum + row.seats, 0),
        unique: new Set([...this.sockets.values()].map(s => s.owner)).size,
        views: this.homes.views.listeners.size, pending: this.pendingLand };
    }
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
      if (request.url === "https://fixture.internal/failure" && request.method === "POST")
        return Response.json(await this.failure(await request.text()));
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
