// One room per installed land release. Only the verified seat can name a
// sender or a body. The optional duel engine judges attacks against recent poses.
import { validLandAction, validLandPose } from "./land-wire.js";
import { LandDuels } from "./land-duels.js";
const LIMIT = 8, IDLE = 90000;
export const PROTOCOL = "obl.land.v1";
export function roomProof(header) {
  const parts = header?.split(/,\s*/);
  if (parts?.length !== 3 || parts[0] !== PROTOCOL ||
      !/^code\.[\w-]{43}$/.test(parts[1]) || !/^proof\.[\w-]{43}$/.test(parts[2])) return null;
  return { code: parts[1].slice(5), verifier: parts[2].slice(6) };
}

// Both the loopback host and a hibernating Cloudflare room use this same
// membership protocol. A new socket for an account replaces just its old seat.
export class LandRoster {
  constructor(arena = null) {
    this.seats = new Map();
    this.latest = new WeakMap();
    this.flags = 0;
    this.duels = arena ? new LandDuels(this, arena) : null;
  }
  join(ws, who, now = Date.now()) {
    this.sweep(now);
    for (const [other, seat] of this.seats) {
      if (seat.owner !== who.owner) continue;
      this.duels?.leave(other);
      this.seats.delete(other);
      this.latest.delete(other);
      other.close(4001, "Joined elsewhere");
    }
    if (this.seats.size >= LIMIT) {
      ws.close(4002, "Room full");
      return;
    }
    const taken = new Set(Array.from(this.seats.values(), s => s.slot));
    let slot = 0;
    while (taken.has(slot)) slot++;
    const seat = { ...who, slot, id: crypto.randomUUID(), seen: now, flags: this.flags };
    if (this.duels) seat.arena = this.duels.arena;
    this.seats.set(ws, seat);
    this.publish();
    // Late arrivals can see even a backgrounded tab. Never retain a history.
    for (const other of this.seats.keys()) {
      const last = this.latest.get(other);
      if (last?.profile) this.send(ws, last.profile);
      if (last?.pose) this.send(ws, last.pose);
    }
    return seat;
  }
  send(ws, data) {
    try { ws.send(data); }
    catch { ws.close(1011, "Send failed"); }
  }
  publish() {
    if (!this.seats.size) { this.flags = 0; return; }
    const players = Array.from(this.seats.values(), ({ id, handle }) => ({ id, handle }));
    for (const [ws, seat] of this.seats) {
      // A hibernating room can resume from any remaining connection.
      if (seat.flags !== this.flags) {
        seat.flags = this.flags;
        ws.serializeAttachment?.(seat);
      }
      this.send(ws, JSON.stringify({ type: "roster", self: seat.id, slot: seat.slot, players, flags: this.flags }));
    }
  }
  leave(ws) {
    this.duels?.leave(ws);
    this.latest.delete(ws);
    if (this.seats.delete(ws)) this.publish();
  }
  message(ws, data, now = Date.now()) {
    const seat = this.seats.get(ws);
    if (!seat) return;
    if (data !== "ping" && now - seat.seen < IDLE && this.relay(ws, seat, data, now)) return;
    if (data !== "ping" || now - seat.seen < 5000 || now - seat.seen >= IDLE) {
      this.leave(ws);
      ws.close(4003, "Invalid room message");
      return;
    }
    seat.seen = now;
    ws.send("pong");
    return seat;
  }
  relay(ws, seat, data, now) {
    if (typeof data !== "string" || data.length > 8192) return false;
    let value;
    try { value = JSON.parse(data); } catch { return false; }
    if (value?.duel !== undefined) return !!this.duels && this.duels.request(ws, value, now);
    let last = this.latest.get(ws);
    if (!last) this.latest.set(ws, last = {});
    const { id } = seat;
    let type, packet;
    if (validLandAction(value)) {
      if (value.action === "activate") {
        // Merge concurrent switches. At most one update per bit per room.
        const flag = 1 << value.key;
        if (!(this.flags & flag)) {
          this.flags |= flag;
          this.publish();
        }
      } else {
        // The source already played the effect. Never replay it on join.
        if (last.pulseNext > now) return true;
        last.pulseNext = now + 100;
        const wire = JSON.stringify({ type: "pulse", id, key: value.key, value: value.value });
        for (const other of this.seats.keys())
          if (other !== ws && !(other.bufferedAmount > 32768)) this.send(other, wire);
      }
      return true;
    }
    if (validLandPose(value)) {
      // A little burst allowance for network jitter. Never queue old poses.
      if (last.next > now + 100) return true;
      last.next = Math.max(now, last.next || 0) + 50;
      this.duels?.pose(ws, value, now);
      type = "pose";
      packet = { type, id, data: value };
    } else {
      if (!value || typeof value.away !== "boolean" || !value.equipment ||
          Object.keys(value).some(k => !["equipment","movements","pets","away","outfit"].includes(k)) ||
          value.outfit != null) return false;
      if (last.raw === data) return true;
      if (last.lookNext > now + 1000) return false;
      last.lookNext = Math.max(now, last.lookNext || 0) + 250;
      last.raw = data;
      type = "profile";
      packet = { type, id, digest: seat.digest || null, appearance: value };
    }
    let wire;
    try { wire = JSON.stringify(packet); } catch { return false; }
    last[type] = wire;
    for (const other of this.seats.keys()) {
      if (other === ws || (type === "pose" && other.bufferedAmount > 32768)) continue;
      this.send(other, wire);
    }
    return true;
  }
  sweep(now) {
    let changed = false;
    for (const [ws, seat] of this.seats) {
      this.duels?.check(ws, now);
      if (now - seat.seen < IDLE) continue;
      this.duels?.leave(ws);
      this.seats.delete(ws);
      this.latest.delete(ws);
      ws.close(4000, "Idle");
      changed = true;
    }
    if (changed) this.publish();
  }
}

// The public Worker validates the visit before forwarding a private upgrade.
// Socket attachments live only as long as a connection. There is no history.
export class LandRoom {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.room = new LandRoster();
    for (const ws of ctx.getWebSockets()) {
      const seat = ws.deserializeAttachment();
      if (seat && ws.readyState === 1) {
        if (seat.arena && !this.room.duels) this.room.duels = new LandDuels(this.room, seat.arena);
        this.room.seats.set(ws, seat);
        this.room.flags |= seat.flags;
      }
    }
  }
  fetch(request) {
    const owner = Number(request.headers.get("x-land-owner"));
    const handle = request.headers.get("x-land-handle"), session = request.headers.get("x-land-session");
    if (request.headers.get("upgrade") !== "websocket" || !Number.isSafeInteger(owner) || owner < 1 || !session || !handle)
      return new Response(null, { status: 403 });
    const arena = request.headers.get("x-land-arena");
    if (!this.room.seats.size) this.room = new LandRoster(arena && JSON.parse(arena));
    if ((this.room.duels ? JSON.stringify(this.room.duels.arena) : null) !== arena)
      return new Response(null, { status: 403 });
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    const seat = this.room.join(server, { owner, handle, session, digest: request.headers.get("x-land-digest") });
    if (seat) {
      server.serializeAttachment(seat);
      if (this.room.seats.size === 1) this.ctx.storage.setAlarm(Date.now() + 30000);
    }
    return new Response(null, { status: 101, webSocket: client, headers: { "Sec-WebSocket-Protocol": PROTOCOL } });
  }
  webSocketMessage(ws, data) {
    const seat = this.room.message(ws, data);
    if (seat) ws.serializeAttachment(seat);
  }
  webSocketClose(ws) {
    this.room.leave(ws);
    ws.close(1000);
  }
  webSocketError(ws) { this.room.leave(ws); }
  async alarm() {
    this.room.sweep(Date.now());
    const live = [...this.room.seats];
    if (!live.length) return;
    await this.ctx.storage.setAlarm(Date.now() + 30000);
    const results = await this.env.DB.batch(live.map(([, seat]) => this.env.DB.prepare(
      `SELECT 1 FROM sessions s JOIN players p ON p.id = s.player_id
       WHERE s.token_hash = ?1 AND p.id = ?2 AND s.expires_at > unixepoch() AND p.banned_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM character_blocks WHERE player_id = p.id)`
    ).bind(seat.session, seat.owner)));
    for (const [i, [ws]] of live.entries()) {
      if (results[i].results.length) continue;
      this.room.leave(ws);
      ws.close(4004, "Visit ended");
    }
  }
}
