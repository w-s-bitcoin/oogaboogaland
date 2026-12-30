// This engine works with a plain LandRoster. No account service, database,
// timers or land scripts. The host supplies authenticated seats and a clock.
import { contact, PLAY_BODY } from "./interaction-book.js";
import { validLandArena, validLandAttack } from "./land-wire.js";
const R = globalThis.BL.duelRules;
const inSpan = (n, span) => n >= span[0] && n <= span[1];

export class LandDuels {
  constructor(room, arena) {
    if (!validLandArena(arena)) throw new Error("Invalid duel arena");
    this.room = room;
    this.arena = arena;
    this.bodies = new WeakMap();
  }
  find(id) {
    for (const [ws, seat] of this.room.seats) if (seat.id === id) return ws;
  }
  tell(ws, data) {
    if (ws.readyState == null || ws.readyState === 1)
      this.room.send(ws, JSON.stringify({ type: "duel", ...data }));
  }
  save(ws) {
    if (ws.readyState == null || ws.readyState === 1) ws.serializeAttachment?.(this.room.seats.get(ws));
  }
  // Each live seat holds its own half. The nonce dies with the match,
  // including when an account changes tabs and gets a replacement seat.
  update(ws, now) {
    const d = this.room.seats.get(ws).match;
    const other = this.room.seats.get(this.find(d.peer))?.match;
    this.save(ws);
    this.tell(ws, { phase: d.phase, id: d.id, peer: d.peer, wait: Math.max(0, d.at - now),
      hp: d.hp, opponentHP: other.hp, outside: d.out != null,
      remaining: (d.out != null ? d.out + R.OUT_MS : d.at + (d.phase === "active" ? R.MAX_MS : 0)) - now });
  }
  end(ws, reason, winner = null) {
    const seat = this.room.seats.get(ws), d = seat?.match;
    if (!d) return;
    for (const socket of [ws, this.find(d.peer)]) {
      const player = this.room.seats.get(socket);
      if (player?.match?.id !== d.id) continue;
      player.match = null;
      this.save(socket);
      this.tell(socket, { phase: "ended", id: d.id, peer: player.id === seat.id ? d.peer : seat.id, reason, winner });
    }
  }
  leave(ws) {
    const d = this.room.seats.get(ws)?.match;
    if (d) this.end(ws, "left", d.phase === "active" ? d.peer : null);
    this.bodies.delete(ws);
  }
  check(ws, now) {
    const d = this.room.seats.get(ws)?.match;
    if (!d) return;
    const other = this.room.seats.get(this.find(d.peer))?.match;
    if (other?.id !== d.id) this.end(ws, "left");
    else if (d.phase !== "active") {
      if (now >= d.at) this.end(ws, "expired");
    } else if (now >= d.at + R.MAX_MS) this.end(ws, "draw");
    else if (d.out != null && now - d.out >= R.OUT_MS) this.end(ws, "fled", d.peer);
  }
  pose(ws, data, now) {
    this.check(ws, now);
    const d = this.room.seats.get(ws).match, arena = this.arena;
    let p = this.bodies.get(ws);
    if (!p) this.bodies.set(ws, p = {});
    p.x = data[0]; p.y = data[1]; p.z = data[2]; p.yaw = data[3];
    p.at = now;
    p.hand = data[5] & 3;
    p.busy = !!(data[11] & 8) || data[15] > 0;
    p.inside = data.length === 31 && inSpan(p.x, arena.x) && inSpan(p.z, arena.z) &&
      p.y >= arena.floor - .12 && p.y <= arena.floor + 2.5;
    if (d?.phase !== "active") return;
    if (d.cut && (!p.inside || p.busy || p.hand !== 1)) {
      d.cut = 0;
      this.save(ws);
    }
    if (!p.inside || p.busy || !(data[11] & 32) || p.hand !== 1) p.wind = null;
    else if (p.wind == null) p.wind = now;
    const out = !p.inside || Math.hypot(p.x - d.x, p.z - d.z) > R.RADIUS;
    if (out !== (d.out != null)) {
      d.out = out ? now : null;
      this.update(ws, now);
    }
  }
  request(ws, msg, now) {
    const seat = this.room.seats.get(ws);
    const op = msg.duel;
    if (op === "attack") {
      if (Object.keys(msg).length !== 3 || !validLandAttack(msg.input)) return false;
      this.check(ws, now);
      const d = seat.match;
      // A 90 ms round lands on alternating frame boundaries. Allow a frame
      // of jitter, then carry any early time forward on the same shot clock.
      const jitter = !this.room.combat.combo ? 0 : Array.isArray(msg.input) ? 34 :
        msg.input === "swing" && d?.cut ? R.CUT_SLACK : 0;
      if (d?.phase === "active" && msg.id === d.id && now >= d.at && now + jitter >= d.next)
        this.attack(ws, d, msg.input, now);
      return true;
    }
    if (!["challenge","accept","decline","cancel","yield"].includes(op) ||
        Object.keys(msg).length !== 2 || typeof msg.id !== "string" || msg.id.length !== 36) return false;
    this.check(ws, now);
    const d = seat.match;
    if (op !== "challenge" && d?.id !== msg.id) return true;
    if (op === "yield" && d.phase === "active") this.end(ws, "forfeit", d.peer);
    if (op === "decline" && d.phase === "invited") this.end(ws, "declined");
    if (op === "cancel" && d.phase === "offered") this.end(ws, "cancelled");
    if (op !== "challenge" && op !== "accept") return true;
    const offer = op === "challenge";
    if (offer ? !!d : d.phase !== "invited") return true;
    if (offer && seat.inviteAfter > now) return true;
    if (offer) seat.inviteAfter = now + 1000 / R.CONTROL_HZ;
    const peer = this.find(offer ? msg.id : d.peer), other = this.room.seats.get(peer);
    const a = this.bodies.get(ws), b = this.bodies.get(peer);
    const reject = reason => {
      if (offer) this.tell(ws,{ phase: "refused", reason });
      else this.end(ws, reason);
      return true;
    };
    if (!other || ws === peer || (offer && other.match)) return reject("busy");
    if (!a?.inside || !b?.inside || now - a.at > 3000 || now - b.at > 3000 ||
        Math.hypot(a.x-b.x,a.z-b.z) > R.CHALLENGE_RANGE) return reject("arena");
    const id = offer ? crypto.randomUUID() : d.id;
    const at = now + (offer ? R.INVITE_MS : R.COUNTDOWN_MS);
    const half = (target,phase) => ({ id, at, phase, peer: target.id, hp: R.HP,
      x: (a.x+b.x)/2, z: (a.z+b.z)/2, next: at, rounds: 90, out: null });
    seat.match = half(other,offer ? "offered" : "active");
    other.match = half(seat,offer ? "invited" : "active");
    a.wind = b.wind = null;
    this.update(ws, now);
    this.update(peer, now);
    return true;
  }
  attack(ws, d, input, now) {
    const peer = this.find(d.peer);
    this.check(peer, now);
    const opponent = this.room.seats.get(peer)?.match;
    const a = this.bodies.get(ws), b = this.bodies.get(peer);
    if (opponent?.id !== d.id || d.out != null || opponent.out != null ||
        !a?.inside || !b?.inside || a.busy || now - a.at > 1500 || now - b.at > 3000) return;
    const dx = b.x-a.x, dz = b.z-a.z;
    let kind;
    if (Array.isArray(input)) {
      if (a.hand !== 2 || !d.rounds) return;
      const [x,y,z] = input;
      // The shooter supplies aim only. Reconstruct the ray from the common
      // shoulder and intersect the same cylinder for every appearance.
      if (x*Math.sin(a.yaw)+z*Math.cos(a.yaw) < 0) return;
      d.rounds--;
      d.next = this.room.combat.combo ? Math.max(now,d.next) + 90 : now + Math.ceil(1000/R.HIT_HZ);
      const from = { x:a.x, y:a.y+1.2, z:a.z }, range = R.RANGE.shot;
      const to = { x:from.x+x*range, y:from.y+y*range, z:from.z+z*range };
      const t = contact(from,to,b,b);
      if (t == null) { this.save(ws); return; }
      kind = from.y+t*y*range > b.y+PLAY_BODY.height*.78 ? "head" : "shot";
    } else {
      const bash = input === "bash";
      if (a.hand !== (bash ? 2 : 1)) return;
      // Only contacts advance the chain. A miss still spends the cooldown.
      const combat = this.room.combat;
      const hit = Math.hypot(dx,dz) <= 2.6+2*PLAY_BODY.radius && Math.abs(a.y-b.y) <= 1.8;
      if (!bash && combat.combo) {
        kind = R.primaryHit(d,now);
        if (!kind) return;
        if (!hit) d.cut = 0;
      } else kind = bash ? "bash" : a.wind != null && now-a.wind >= 740 ? "charged" : "swing";
      a.wind = null;
      d.next = now + (bash ? 280 : combat.cooldown);
      this.save(ws);
      if (!hit) return;
    }
    const damage = this.room.combat[kind];
    opponent.hp = Math.max(0,opponent.hp-damage);
    if (!opponent.hp) { this.end(ws,"defeat",this.room.seats.get(ws).id); return; }
    this.update(ws, now);
    this.update(peer, now);
  }
}
