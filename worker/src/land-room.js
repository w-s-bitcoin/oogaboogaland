// One room per installed land release. Only the verified seat can name a
// sender or a body. The optional duel engine judges attacks against recent poses.
import { landInEarshot, landMaxSeats, landVoiceBytes, landVoiceRange, validLandAction, validLandPose } from "./land-wire.js";
import { LandDuels } from "./land-duels.js";
import { landCombat } from "./land-combat.js";
const LIMIT = 8, IDLE = 90000;
export const PROTOCOL = "obl.land.v1";
export function roomProof(header) {
  const parts = header?.split(/,\s*/);
  const expanded = parts?.length === 4 && parts[3] === "roster." + landMaxSeats;
  if ((!expanded && parts?.length !== 3) || parts[0] !== PROTOCOL ||
      !/^code\.[\w-]{43}$/.test(parts[1]) || !/^proof\.[\w-]{43}$/.test(parts[2])) return null;
  return { code: parts[1].slice(5), verifier: parts[2].slice(6), ...(expanded ? { roster: landMaxSeats } : {}) };
}

// Both the loopback host and a hibernating Cloudflare room use this same
// membership protocol. A new socket for an account replaces just its old seat.
export class LandRoster {
  // Invited visits use foreground sockets and Core-owned appearances.
  // Only the trusted Worker selects this mode.
  invited = false;
  constructor(arena = null, voice = false, primaryCombat) {
    this.seats = new Map();
    this.combat = landCombat(primaryCombat);
    this.latest = new WeakMap();
    this.voice = voice === true;
    this.flags = 0;
    this.duels = arena ? new LandDuels(this, arena) : null;
  }
  join(ws, who, now = Date.now()) {
    this.sweep(now);
    for (const [other, seat] of this.seats) {
      if (seat.owner !== who.owner) continue;
      this.forget(other);
      other.close(4001, "Joined elsewhere");
    }
    if (this.seats.size >= (this.invited ? 2 : this.operations?.homes?.scale.seats ?? LIMIT)) {
      ws.close(4002, "Room full");
      return;
    }
    const taken = new Set(Array.from(this.seats.values(), s => s.slot));
    let slot = 0;
    while (taken.has(slot)) slot++;
    const seat = { ...who, slot, id: crypto.randomUUID(), seen: now, flags: this.flags, primaryCombat: this.combat.version };
    if (this.duels) seat.arena = this.duels.arena;
    if (this.voice) seat.chat = null;
    this.seats.set(ws, seat);
    if (this.operations?.homes?.scale.roster) {
      // During a reconnect wave send one roster per recipient per window.
      // A new client must see its greeting before any player frames.
      if (!this.arrivals) {
        this.arrivals = new Set();
        this.greeting = setTimeout(() => this.publish(), 50);
      }
      this.arrivals.add(ws);
    } else {
      this.publish();
      this.replay(ws);
    }
    return seat;
  }
  replay(ws) {
    // Late arrivals can see even a backgrounded tab. Never retain a history.
    for (const other of this.seats.keys()) {
      const last = this.latest.get(other);
      if (last?.profile) this.send(ws, last.profile);
      if (last?.pose) this.send(ws, last.pose);
    }
  }
  send(ws, data) {
    if (this.arrivals?.has(ws)) return;
    if (this.operations && !this.operations.permitSend(data)) return;
    try { ws.send(data); }
    catch { ws.close(1011, "Send failed"); }
  }
  takeArrivals() {
    const arrivals = this.arrivals;
    if (arrivals) {
      clearTimeout(this.greeting);
      this.arrivals = null;
    }
    return arrivals;
  }
  publish() {
    const arrivals = this.takeArrivals();
    if (!this.seats.size) {
      if (this.flags) this.operations?.saveFlags?.(0);
      this.flags = 0;
      return;
    }
    const players = Array.from(this.seats.values(), ({ id, handle, slot, chat }) =>
      this.voice ? { id, handle, slot, listening: !!chat } : { id, handle });
    for (const [ws, seat] of this.seats) {
      // A hibernating room can resume from any remaining connection.
      if (!this.invited && seat.flags !== this.flags) {
        seat.flags = this.flags;
        ws.serializeAttachment?.(seat);
      }
      this.send(ws, JSON.stringify({ type: "roster", self: seat.id, slot: seat.slot, players, flags: this.flags,
        poses: this.operations?.homes?.views ? 1 : undefined }));
    }
    if (arrivals) for (const ws of arrivals) this.replay(ws);
  }
  forget(ws) {
    const seat = this.seats.get(ws);
    if (!seat) return false;
    if (this.arrivals?.delete(ws) && !this.arrivals.size) this.takeArrivals();
    this.operations?.motion?.release(seat.motion);
    this.operations?.homes?.views?.forget(ws, seat.slot);
    this.duels?.leave(ws);
    this.latest.delete(ws);
    return this.seats.delete(ws);
  }
  leave(ws) {
    if (this.forget(ws)) this.publish();
  }
  // Losing a private link or writer removes a group at once. Retire
  // every lease immediately, then tell the survivors once for this turn.
  lost(ws) {
    if (!this.forget(ws) || this.notifying) return;
    this.notifying = true;
    queueMicrotask(() => {
      this.notifying = false;
      if (this.seats.size) this.publish();
    });
  }
  message(ws, data, now = Date.now()) {
    const seat = this.seats.get(ws);
    if (!seat || this.arrivals?.has(ws)) return;
    if (data !== "ping" && now - seat.seen < IDLE && this.relay(ws, seat, data, now)) return;
    if (data !== "ping" || now - seat.seen < 5000 || now - seat.seen >= IDLE) {
      this.leave(ws);
      ws.close(4003, "Invalid room message");
      return;
    }
    seat.seen = now;
    this.send(ws, "pong");
    return seat;
  }
  // Only the chamber speaks this part of the protocol. Seat IDs expire on
  // replacement. A stale allowlist never grants a new occupant audio.
  voiceControl(ws, seat, last, value, now) {
    if (!this.voice || last.controlNext > now + 2000) return false;
    last.controlNext = Math.max(now, last.controlNext || 0) + 100;
    const before = !!seat.chat;
    if (value.voice === "leave" && Object.keys(value).length === 1) seat.chat = null;
    else {
      const { voice, radius, peers } = value;
      if ((voice !== "listen" && voice !== "talk") || Object.keys(value).length !== 3 ||
          !Number.isFinite(radius) || radius < 1 || radius > landVoiceRange ||
          !Array.isArray(peers) || peers.length >= (this.operations?.homes?.scale.seats ?? LIMIT) ||
          !peers.every(id => typeof id === "string" && /^[0-9a-f-]{36}$/.test(id))) return false;
      if (!before && this.operations && this.operations.listeners() >= this.operations.budget.limits.voice) {
        this.operations.budget.denied++;
        this.send(ws, '{"type":"voice-full"}');
        return true;
      }
      seat.chat = { talk: voice === "talk", radius, peers };
    }
    ws.serializeAttachment?.(seat);
    if (before !== !!seat.chat) this.publish();
    return true;
  }
  audio(ws, seat, last, data, now) {
    if (!this.voice || data.byteLength !== landVoiceBytes || !seat.chat?.talk) return false;
    if (last.audioNext > now + 80) return true;
    last.audioNext = Math.max(now, last.audioNext || 0) + 40;
    new Uint8Array(data)[0] = seat.slot;
    for (const [other, peer] of this.seats) {
      if (other === ws || !peer.chat || other.bufferedAmount > 8192 || now - peer.seen >= IDLE ||
          !seat.chat.peers.includes(peer.id) || !peer.chat.peers.includes(seat.id)) continue;
      if (landInEarshot(last, this.latest.get(other), now, peer.chat.radius)) this.send(other, data);
    }
    return true;
  }
  relay(ws, seat, data, now) {
    let last = this.latest.get(ws);
    if (!last) this.latest.set(ws, last = {});
    if (data instanceof ArrayBuffer) return this.audio(ws, seat, last, data, now);
    if (typeof data !== "string" || data.length > (this.invited ? 512 : 8192)) return false;
    let value;
    try { value = JSON.parse(data); } catch { return false; }
    if (value?.poses === 1 && this.operations?.homes?.views && Object.keys(value).length === 1) {
      this.operations.homes.views.enable(ws);
      return true;
    }
    if (value?.duel !== undefined) return !!this.duels && this.duels.request(ws, value, now);
    if (value?.voice !== undefined) return this.voiceControl(ws, seat, last, value, now);
    const { id } = seat;
    if (validLandAction(value)) {
      if (value.action === "activate") {
        // Merge concurrent switches. At most one update per bit per room.
        const flag = 1 << value.key;
        if (!(this.flags & flag)) {
          this.flags |= flag;
          this.operations?.saveFlags?.(this.flags);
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
      if (this.operations?.motion) {
        this.operations.motion.submit(this, ws, seat, value, now);
        return true;
      }
      return this.pose(ws, seat, value, now);
    }
    if (this.invited || !value || typeof value.away !== "boolean" || !value.equipment ||
        Object.keys(value).some(k => !["equipment","movements","pets","away","outfit"].includes(k)) ||
        value.outfit != null) return false;
    if (last.raw === data) return true;
    if (last.lookNext > now + 1000) return false;
    last.lookNext = Math.max(now, last.lookNext || 0) + 250;
    last.raw = data;
    if (seat.gear) Object.assign(value, seat.gear);
    return this.broadcast(ws, last, { type: "profile", id, digest: seat.digest || null, appearance: value });
  }
  refreshGear(ws, seat, gear) {
    if (JSON.stringify(seat.gear) === JSON.stringify(gear)) return;
    seat.gear = gear;
    ws.serializeAttachment?.(seat);
    const last = this.latest.get(ws);
    if (!last?.raw) return;
    const appearance = Object.assign(JSON.parse(last.raw), gear);
    this.broadcast(ws, last, { type: "profile", id: seat.id, digest: seat.digest || null, appearance });
  }
  // Only confirmed positions enter the duel, proximity and late-join caches.
  pose(ws, seat, value, now) {
    const last = this.latest.get(ws);
    this.duels?.pose(ws, value, now);
    if (this.voice) { last.feet = value; last.at = now; }
    return this.broadcast(ws, last, { type: "pose", id: seat.id, data: value });
  }
  broadcast(ws, last, packet) {
    const type = packet.type;
    let wire;
    try { wire = JSON.stringify(packet); } catch { return false; }
    last[type] = wire;
    const views = type === "pose" && this.operations?.homes?.views;
    if (views) {
      views.offer(this, this.seats.get(ws), packet.data);
      if (views.listeners.size === this.seats.size) return true;
    }
    for (const other of this.seats.keys()) {
      if (other === ws || (type === "pose" && (other.bufferedAmount > 32768 || views?.listeners?.has(other)))) continue;
      this.send(other, wire);
    }
    return true;
  }
  sweep(now) {
    let changed = false;
    for (const [ws, seat] of this.seats) {
      this.duels?.check(ws, now);
      if (now - seat.seen < IDLE) continue;
      this.forget(ws);
      ws.close(4000, "Idle");
      changed = true;
    }
    if (changed) this.publish();
  }
}

// The public Worker validates the visit before forwarding a private upgrade.
// Socket attachments live only as long as a connection. There is no history.
export async function checkLandSessions(db, seats, decode) {
  if (!Array.isArray(seats) || !seats.length || seats.length > LIMIT || seats.some(({ owner, session }) =>
    !Number.isSafeInteger(owner) || owner < 1 || typeof session !== "string" || !session || session.length > 128))
    throw Error("Invalid seat check");
  const results = await db.batch(seats.map(seat => db.prepare(
    `SELECT ${decode ? "e.item, e.version, e.size, e.revision, e.declined, e.wardrobe, e.pet_trip" : "1"}
     FROM sessions s JOIN players p ON p.id = s.player_id
     ${decode ? "LEFT JOIN player_equipment e ON e.player_id = p.id" : ""}
     WHERE s.token_hash = ?1 AND p.id = ?2 AND s.expires_at > unixepoch() AND p.banned_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM character_blocks WHERE player_id = p.id)`
  ).bind(seat.session, seat.owner)));
  return results.map(({ results }) => {
    if (!results.length) return false;
    if (!decode) return true;
    try { return decode(results[0]); } catch { return false; }
  });
}

export class LandRoom {
  constructor(ctx, env, operations, version) {
    this.ctx = ctx;
    this.env = env;
    this.operations = operations;
    this.version = version;
    this.room = new LandRoster();
    for (const ws of ctx.getWebSockets()) {
      const seat = ws.deserializeAttachment();
      if (seat && ws.readyState === 1) {
        // The elastic coordinator never owns a browser socket. A direct
        // attachment here belongs to a previous, eight-slot deployment.
        if (version && (operations?.homes || seat.version !== version || !!seat.motion !== !!operations?.motion ||
            !!env.LAND_BUILDER !== !!seat.gear)) {
          if (seat.motion) operations?.motion?.release(seat.motion);
          ws.serializeAttachment(null);
          ws.close(4013, "Release changed");
          continue;
        }
        if (!this.room.seats.size) this.room = new LandRoster(seat.arena, false, seat.primaryCombat);
        if (landCombat(seat.primaryCombat)!==this.room.combat) {
          if (seat.motion) operations.motion.release(seat.motion);
          ws.close(4004, "Combat revision changed");
          continue;
        }
        if (Object.hasOwn(seat, "chat")) this.room.voice = true;
        this.room.seats.set(ws, seat);
        this.room.flags |= seat.flags;
      }
    }
    this.room.operations = operations;
  }
  fetch(request) {
    const owner = Number(request.headers.get("x-land-owner"));
    const handle = request.headers.get("x-land-handle"), session = request.headers.get("x-land-session");
    if (request.headers.get("upgrade") !== "websocket" || !Number.isSafeInteger(owner) || owner < 1 || !session || !handle)
      return new Response(null, { status: 403 });
    const arena = request.headers.get("x-land-arena");
    const voice = request.headers.get("x-land-voice") === "1";
    const revision = request.headers.get("x-land-combat") ?? "1";
    let combat;
    try { combat = landCombat(Number(revision)); } catch { return new Response(null, { status: 403 }); }
    // A rejected upgrade must not evict an existing writer. Check again
    // after admission in case the last seat left and the room reopened.
    if (String(combat.version) !== revision || this.room.seats.size && !this.compatible(arena, voice, combat))
      return new Response(null, { status: 403 });
    const who = { owner, handle, session, digest: request.headers.get("x-land-digest") };
    if (this.env.LAND_BUILDER) return this.verifyGear(who, arena, voice, combat);
    return this.admit(who, arena, voice, combat);
  }
  async verifyGear(who, arena, voice, combat) {
    const { owner, session } = who;
    const checked = await this.env.LAND_SESSIONS.looks([{ owner, session }]);
    who.gear = checked[0];
    checked[Symbol.dispose]?.();
    if (!who.gear?.equipment || this.operations.budget.blocked() ||
        this.operations.budget.state.mode !== "open") return new Response(null, { status: 403 });
    return this.admit(who, arena, voice, combat);
  }
  admit(who, arena, voice, combat) {
    if (this.operations?.motion) {
      const enter = connection => this.operations.motion.join(who.owner, motion => {
        if (this.operations.budget.blocked() || this.operations.budget.state.mode !== "open" ||
            connection && connection.server.readyState !== 1) return new Response(null, { status: 503 });
        return this.accept({ ...who, motion }, arena, voice, combat, connection);
      });
      return this.operations.homes ? this.operations.homes.open(enter) : enter();
    }
    return this.accept(who, arena, voice, combat);
  }
  compatible(arena, voice, combat) {
    return this.room.combat === combat && this.room.voice === voice &&
      (this.room.duels ? JSON.stringify(this.room.duels.arena) : null) === arena;
  }
  accept(who, arena, voice, combat, connection) {
    if (!this.room.seats.size) {
      this.room = new LandRoster(arena && JSON.parse(arena), voice, combat.version);
      this.room.flags = this.operations?.recoverFlags?.() || 0;
    }
    this.room.operations = this.operations;
    if (!this.compatible(arena, voice, combat)) return new Response(null, { status: 403 });
    let server, response;
    if (connection) ({ server, response } = connection);
    else {
      const pair = Object.values(new WebSocketPair());
      server = pair[1];
      this.ctx.acceptWebSocket(server);
      response = new Response(null, { status: 101, webSocket: pair[0], headers: { "Sec-WebSocket-Protocol": PROTOCOL } });
    }
    const seat = this.room.join(server, who);
    if (seat) {
      if (this.version) seat.version = this.version;
      server.serializeAttachment?.(seat);
      if (this.room.seats.size === 1) this.schedule();
    } else if (who.motion) {
      this.operations.motion.release(who.motion);
    }
    return response;
  }
  webSocketMessage(ws, data) {
    const seat = this.room.message(ws, data);
    if (seat) ws.serializeAttachment?.(seat);
  }
  webSocketClose(ws) {
    this.room.leave(ws);
    if (!this.operations) ws.close(1000);
  }
  webSocketError(ws) { this.room.leave(ws); }
  schedule() {
    return this.ctx.storage.setAlarm(Date.now() + (this.operations?.motion ? 20000 : 30000));
  }
  async alarm() {
    if (this.operations?.budget.hostingBlocked(Date.now())) return this.operations.disconnectLand();
    this.room.sweep(Date.now());
    const live = [...this.room.seats];
    if (!live.length) return;
    await this.schedule();
    const seats = live.map(([, { session, owner }]) => ({ session, owner }));
    let results;
    if (this.operations) {
      try {
        results = [];
        for (let i = 0; i < seats.length; i += LIMIT) {
          const batch = seats.slice(i, i + LIMIT);
          const checked = this.env.LAND_BUILDER ? await this.env.LAND_SESSIONS.looks(batch) :
            await this.env.LAND_SESSIONS.check(batch);
          if (!Array.isArray(checked) || checked.length !== batch.length) throw Error("Missing session verdict");
          results.push(...checked);
          checked[Symbol.dispose]?.();
        }
      }
      catch {
        await this.operations.assetResult(false);
        results = [];
      }
    } else results = await checkLandSessions(this.env.DB, seats);
    for (const [i, [ws, seat]] of live.entries()) {
      if (this.room.seats.get(ws) !== seat) continue;
      if (this.env.LAND_BUILDER && results[i]?.equipment) {
        this.room.refreshGear(ws, seat, results[i]);
        continue;
      }
      if (!this.env.LAND_BUILDER && results[i] === true) continue;
      this.room.leave(ws);
      ws.close(4004, "Visit ended");
    }
    if (this.operations?.motion) await this.operations.motion.renew(this.room);
  }
}
