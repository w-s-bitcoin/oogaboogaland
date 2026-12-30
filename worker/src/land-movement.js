// The operator supplies both namespaces. No land script or browser selects
// a directory, owner, account, lease, generation or input sequence.
import { PlatformDirectory } from "./movement-directory.js";
import { PlatformOwner } from "./movement-owner.js";
import { rpcValue } from "./socket-home.js";
import { landCoordinates } from "./land-wire.js";
import { landScale, rosterSize, target } from "./land-scaling.js";

const managed = Object.freeze({
  zone: "land",
  directory: "land-v1",
  singleGateway: true,
  ownerName: n => "land-owner-" + n,
  scaling: landScale,
  enabled: env => (env.LAND_MULTIPLAYER === "partitioned-v1" || !!rosterSize(env.LAND_MULTIPLAYER) && !!env.LAND_HOMES) &&
    !!env.MOVEMENT_OWNERS && !!env.LAND_DIRECTORY,
  position: p => landCoordinates(p.x, p.y, p.z, p.yaw)
});

export class LandDirectory extends PlatformDirectory {
  static platform = managed;
}
export class LandMovementOwner extends PlatformOwner {
  static platform = managed;
}

const lease = (a, session) => ({ id: a.id, session, owner: a.owner, generation: a.generation,
  expiresAt: a.expiresAt, high: a.sequence });
const unavailable = () => new Response(null, { status: 503 });
const live = a => a.ok && a.state === "active" && !a.awaiting && a.expiresAt > Date.now();

export class LandMotion {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.joining = new Set();
    this.batches = new Map();
    this.scale = landScale(env);
    this.quiet = 0;
  }
  command(q) {
    return rpcValue(this.env.LAND_DIRECTORY.getByName(managed.directory).command(q));
  }

  // Only one authenticated gateway admits players to this namespace. On a
  // replacement, fence even an orphan left by a failed upgrade or lost reply.
  async join(id, accept) {
    if (!managed.enabled(this.env) || this.joining.has(id)) return unavailable();
    this.joining.add(id);
    let pending;
    try {
      const session = crypto.randomUUID();
      const q = { op: "admit", id, session, zone: managed.zone, body: "visitor-" + id, replace: 0 };
      let a = await this.command(q);
      if (a.code === "stale" && a.generation) a = await this.command({ ...q, replace: a.generation });
      if (!live(a)) return unavailable();
      pending = lease(a, session);
      const response = accept(pending);
      if (response.status === 101) pending = null;
      return response;
    } finally {
      if (pending) this.release(pending);
      this.joining.delete(id);
      this.quiet = 0;
    }
  }

  release(m) {
    this.batches.get(m.owner)?.delete(m.id);
    // A handoff can finish just before the socket closes. Only a read for
    // this exact connection can recover that new generation for release.
    this.ctx.waitUntil(this.command({ ...m, op: "release" }).then(async result => {
      if (result.code !== "stale") return;
      const a = await this.command({ op: "read", id: m.id, session: m.session });
      if (live(a)) await this.command({ ...lease(a, m.session), op: "release" });
    }).catch(() => {})); // A lost release expires in the directory and owner.
  }

  // One latest sample per seat, one in-flight batch per owner. A slow
  // partition cannot build a backlog or stall another partition's inputs.
  submit(room, ws, seat, value, now) {
    const { owner, id } = seat.motion;
    const active = this.batches.get(owner);
    const batch = active || new Map();
    batch.set(id, { room, ws, seat, value, now });
    if (active) return;
    this.batches.set(owner, batch);
    this.ctx.waitUntil(this.flush(owner, batch));
  }

  async flush(owner, batch) {
    try {
      while (batch.size) {
        await new Promise(resolve => setTimeout(resolve, 8));
        const frames = [...batch.values()];
        batch.clear();
        const moves = [];
        for (const f of frames) {
          const { room, ws, seat, value } = f;
          if (room.seats.get(ws) !== seat || seat.motion.owner !== owner) continue;
          const m = f.motion = seat.motion, last = room.latest.get(ws);
          // Reserve a sequence range in the socket attachment. After a
          // wake the next range starts above every possible in-flight input.
          if (!last.sequence || last.sequence >= m.high) {
            last.sequence = m.high;
            m.high += 1024;
            ws.serializeAttachment?.(seat);
          }
          f.sequence = ++last.sequence;
          moves.push({ id: m.id, owner, generation: m.generation, session: m.session, zone: managed.zone,
            sequence: f.sequence, x: value[0], y: value[1], z: value[2], yaw: value[3] });
        }
        if (!moves.length) continue;
        let reply;
        try {
          const writer = this.env.MOVEMENT_OWNERS.getByName(managed.ownerName(owner));
          reply = await rpcValue(writer.input(owner, moves));
        } catch { /* Fail closed below. */ }
        for (const f of frames) {
          const { room, ws, seat, motion: m, value, now } = f;
          if (!m || room.seats.get(ws) !== seat || seat.motion !== m) continue;
          if (!reply?.ok) { this.end(room, ws); continue; }
          const row = reply.accepted.find(p => p.id === m.id && p.owner === owner && p.session === m.session &&
            p.generation === m.generation && p.sequence === f.sequence);
          if (row) {
            if (Date.now() < m.expiresAt) room.pose(ws, seat, value, now);
          } else await this.refresh(room, ws, m, f);
        }
      }
    } finally {
      this.batches.delete(owner);
    }
  }

  end(room, ws) {
    room.leave(ws);
    ws.close(4012, "Movement unavailable");
  }

  async refresh(room, ws, prior, frame) {
    const a = await this.command({ op: "read", id: prior.id, session: prior.session }).catch(() => null);
    const seat = room.seats.get(ws);
    if (seat?.motion !== prior) return;
    if (!a || !live(a) || a.generation === prior.generation) return this.end(room, ws);
    const queued = this.batches.get(prior.owner);
    const latest = queued?.get(prior.id) || frame;
    queued?.delete(prior.id);
    seat.motion = lease(a, prior.session);
    const last = room.latest.get(ws);
    if (last) last.sequence = 0;
    ws.serializeAttachment?.(seat);
    if (latest) this.submit(room, ws, seat, latest.value, latest.now);
  }

  async renew(room) {
    const groups = new Map();
    for (const [ws, seat] of room.seats) {
      const m = seat.motion;
      if (!groups.has(m.owner)) groups.set(m.owner, []);
      groups.get(m.owner).push({ ws, m });
    }
    await Promise.all(Array.from(groups, async ([owner, group]) => {
      const result = await this.command({ op: "renew", owner, members: group.map(p => p.m) }).catch(() => null);
      for (const { ws, m } of group) {
        const seat = room.seats.get(ws);
        if (seat?.motion !== m) continue;
        if (!result?.ok) this.end(room, ws);
        else if (!result.accepted.includes(m.id)) await this.refresh(room, ws, m);
        else {
          m.expiresAt = result.expiresAt;
          ws.serializeAttachment?.(seat);
        }
      }
    }));
    if (this.scale) await this.compact(room);
  }

  // Two quiet renewal windows before reclaiming a sparse owner. Leave a
  // spare seat below the split threshold. Only the directory can move it.
  async compact(room) {
    const load = new Map();
    for (const [ws, seat] of room.seats) {
      const n = seat.motion.owner;
      if (!load.has(n)) load.set(n, []);
      load.get(n).push(ws);
    }
    const owners = [...load.keys()].sort((a,b) => load.get(a).length - load.get(b).length || b-a);
    const source = load.get(owners[0]);
    const destination = owners.slice(1).find(n => source.length + load.get(n).length < target);
    if (!destination || this.joining.size || source.some(ws => !room.latest.get(ws)?.pose)) {
      this.quiet = 0;
      return;
    }
    if (++this.quiet < 2) return;
    for (const ws of source) {
      const m = room.seats.get(ws)?.motion;
      if (!m || !this.quiet || this.joining.size) break;
      const result = await this.command({ ...m, op: "move", destination, transfer: crypto.randomUUID() });
      if (result.ok) await this.refresh(room, ws, m);
    }
    this.quiet = 0;
  }
}
