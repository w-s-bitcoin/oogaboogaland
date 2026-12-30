// One named Durable Object per managed land. The private binding owns all
// mutations. A page can ask only whether its exact release is still running.
const KEY = "land-operations-v1";
const SHA = /^[a-f0-9]{64}$/;
function size(data) {
  if (typeof data !== "string") return data.byteLength;
  let bytes = data.length;
  for (let i = 0; i < data.length; i++) {
    const point = data.codePointAt(i);
    if (point > 65535) i++;
    if (point > 127) bytes += point > 2047 ? 2 : 1;
  }
  return bytes;
}
const count = n => Number.isSafeInteger(n) && n >= 0;
const minute = now => Math.floor(now / 60000);
const windowFor = now => ({ minute: minute(now), requests: 0, joins: 0, bytes: 0, until: 0 });
const initial = now => ({ revision: 0, mode: "open", revoked: [], limits: {}, window: windowFor(now) });
const reject = status => new Response(null, { status, headers: { "Cache-Control": "no-store" } });

// UTC calendar months. Persist socket allowances in chunks, never one storage
// write per packet. A cold start forfeits unused credit rather than reissuing it.
function period(now) {
  const date = new Date(now);
  return { month: date.toISOString().slice(0, 7), end: Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1),
    requests: 0, joins: 0, assetBytes: 0, messages: 0, wireBytes: 0, spentMicros: 0, exhausted: "" };
}
const monthly = ["requests", "joins", "assetBytes", "messages", "wireBytes", "spentMicros"];
const stale = (state, now) => state.monthly.spentMicros !== undefined &&
  (!state.period.reportedAt || now - state.period.reportedAt > 15 * 60000);

// These are technical ceilings. Operators can lower any of them, including to
// zero. Never change the arena's slot count or spend another land's allowance.
export function ceilings(land, native, managedSeats = 8) {
  const seats = native ? land === "valhodl" ? 40 : 64 : managedSeats;
  return { seats, ...(native ? {} : { voice: seats }), requests: 600, joins: seats * 6,
    assetBytes: 512 * 1024 * 1024, messages: seats * 80, wireBytes: seats * 256 * 1024 };
}

export class Budget {
  constructor(land, version, native, saved, now = Date.now(), managedSeats, reviewId) {
    if (!SHA.test(version)) throw Error("Expected immutable release");
    if (reviewId !== undefined && (native || !SHA.test(reviewId))) throw Error("Invalid builder review");
    this.reviewId = reviewId;
    this.land = land;
    this.version = version;
    this.max = ceilings(land, native, managedSeats);
    this.state = saved || initial(now);
    // A rollback to a smaller build cannot inherit a larger grant.
    for (const key of Object.keys(this.state.limits))
      this.state.limits[key] = Math.min(this.state.limits[key], this.max[key]);
    this.state.monthly ||= {};
    this.messageCredit = this.byteCredit = 0;
    this.roll(now);
    this.limits = { ...this.max, ...this.state.limits };
    this.second = -1;
    this.messages = this.wire = 0;
    this.denied = this.errors = this.dropped = 0;
    this.reason = "";
    this.failures = 0;
    this.changed = false;
  }
  roll(now) {
    if (!this.state.period || now >= this.state.period.end) {
      this.state.period = period(now);
      if (this.state.monthly.messages === 0) this.state.period.exhausted = "messages";
      else if (this.state.monthly.wireBytes === 0) this.state.period.exhausted = "wireBytes";
      this.messageCredit = this.byteCredit = 0;
    }
    return this.state.period;
  }
  current(now) {
    this.roll(now);
    const w = this.state.window;
    if (w.minute < minute(now)) {
      this.state.window = windowFor(now);
      this.state.window.until = w.until;
    }
    return this.state.window;
  }
  // Hosted builders need a current approval for these exact bytes. Ordinary
  // meter updates, a restart or an emergency resume cannot renew the grant.
  hostingBlocked(now) {
    if (!this.reviewId) return false;
    const { hosting, period } = this.state;
    return hosting?.reviewId !== this.reviewId || hosting.version !== this.version ||
      hosting.month !== period.month || now >= period.end || now >= hosting.until ||
      period.spentMicros >= hosting.ceiling;
  }
  blocked(version = this.version, now = Date.now()) {
    const { period: p, monthly: caps } = this.state;
    return this.hostingBlocked(now) || this.state.mode === "stop" || !!p.exhausted || p.spentMicros >= caps.spentMicros ||
      this.state.revoked.includes(this.version) || this.state.revoked.includes(version);
  }
  status(players, voice, now = Date.now()) {
    const w = this.current(now);
    const { period: p, monthly: caps } = this.state;
    const period = { ...p, messages: p.messages - this.messageCredit, wireBytes: p.wireBytes - this.byteCredit };
    const monthly = { ...caps };
    if (this.reviewId && this.state.hosting?.reviewId === this.reviewId)
      monthly.spentMicros = Math.min(monthly.spentMicros ?? Infinity, this.state.hosting.ceiling);
    return { land: this.land, release: this.version, revision: this.state.revision,
      mode: this.state.mode, revoked: this.state.revoked.slice(), limits: { ...this.limits },
      monthly, period,
      ...(this.reviewId ? { reviewId: this.reviewId, hostingBlocked: this.hostingBlocked(now) } : {}),
      available: !this.blocked(this.version, now), admitting: !this.blocked(this.version, now) && !stale(this.state, now) && this.state.mode === "open" && w.until <= now &&
        players < this.limits.seats && w.joins < this.limits.joins && !(p.joins >= caps.joins),
      players, voice, usage: { ...w }, denied: this.denied, errors: this.errors, dropped: this.dropped, reason: this.reason };
  }
  change(command, players, voice, now = Date.now()) {
    const { land, release, revision, action, limits, version } = command;
    const state = this.state;
    if (this.land !== land || this.version !== release || revision !== state.revision) throw Error("Stale land command");
    this.roll(now);
    const next = structuredClone(state);
    if (action === "monthly") {
      if (!limits || !Object.keys(limits).length) throw Error("Missing monthly limits");
      for (const [key, value] of Object.entries(limits)) {
        if (!monthly.includes(key) || !count(value)) throw Error("Invalid monthly limit");
        next.monthly[key] = value;
      }
      // Return this instance's unspent reservation before resizing it.
      const p = next.period;
      p.messages -= this.messageCredit;
      p.wireBytes -= this.byteCredit;
      p.exhausted = p.messages >= next.monthly.messages ? "messages" :
        p.wireBytes >= next.monthly.wireBytes ? "wireBytes" : "";
    } else if (action === "spend" || action === "hosting") {
      if (command.month !== next.period.month || !count(command.spentMicros) || !count(command.measuredAt) ||
          command.measuredAt > now || now - command.measuredAt > 15 * 60000 ||
          command.measuredAt < (next.period.reportedAt || 0) || period(command.measuredAt).month !== command.month ||
          command.spentMicros < next.period.spentMicros) throw Error("Invalid cumulative spend");
      next.period.spentMicros = command.spentMicros;
      next.period.reportedAt = command.measuredAt;
      if (action === "hosting") {
        const { reviewId, ceiling, month, measuredAt } = command;
        if (!this.reviewId || reviewId !== this.reviewId || !count(ceiling) || !ceiling ||
            next.revoked.includes(release)) throw Error("Invalid hosting grant");
        next.hosting = { reviewId, version: release, month, ceiling, until: measuredAt + 15 * 60000 };
      }
    } else if (action === "limits") {
      if (!limits || !Object.keys(limits).length) throw Error("Missing limits");
      for (const [key, value] of Object.entries(limits)) {
        if (!Object.hasOwn(this.max, key) || !count(value) || value > this.max[key]) throw Error("Invalid land limit");
        next.limits[key] = value;
      }
      if (players > next.limits.seats || (voice !== null && voice > next.limits.voice)) throw Error("Drain active seats first");
    } else if (action === "revoke") {
      if (typeof version !== "string" || !SHA.test(version) || next.revoked.includes(version) ||
          next.revoked.length >= 64) throw Error("Invalid or full revocation list");
      next.revoked.push(version);
      if (version === release) next.mode = "stop";
    } else if (action === "resume") {
      if (next.revoked.includes(release)) throw Error("Deploy a different reviewed release");
      next.mode = "open";
    } else if (action === "drain" || action === "stop") {
      if (action === "drain" && state.mode === "stop") throw Error("Stopped land");
      if (action === "stop") delete next.hosting;
      next.mode = action;
    } else throw Error("Unknown land command");
    if (action !== "spend") next.revision++;
    return next;
  }
  overload(reason, now) {
    this.reason = reason;
    const w = this.current(now);
    if (w.until <= now) {
      w.until = now + 10000;
      this.changed = true;
    }
  }
  failure(now) {
    this.errors++;
    if (++this.failures >= 3) this.overload("service", now);
  }
  admit(kind, version, bytes, now) {
    const w = this.current(now);
    const { period: p, monthly: caps } = this.state;
    let status = 0;
    if (this.blocked(version, now)) status = 410;
    else if (kind === "probe") return 204;
    else if (this.state.mode === "drain" || stale(this.state, now)) status = 503;
    else if (w.until > now) status = 429;
    else if (kind === "join" ? p.joins >= caps.joins :
        (kind !== "bytes" && p.requests >= caps.requests) || bytes > caps.assetBytes - p.assetBytes) {
      this.reason = "monthly";
      status = 429;
    } else if (kind === "join" ? w.joins >= this.limits.joins :
        (kind !== "bytes" && w.requests >= this.limits.requests) || bytes > this.limits.assetBytes - w.bytes) {
      this.overload(kind, now);
      status = 429;
    }
    if (status) { this.denied++; return status; }
    if (kind === "join") { w.joins++; p.joins++; }
    else {
      if (kind !== "bytes") { w.requests++; p.requests++; }
      w.bytes += bytes;
      p.assetBytes += bytes;
    }
    this.changed = true;
    return 204;
  }
  packet(bytes, now) {
    const p = this.roll(now);
    const second = Math.floor(now / 1000);
    if (second !== this.second) { this.messages = this.wire = 0; this.second = second; }
    if (this.blocked(this.version, now) || (bytes === null ? ++this.messages > this.limits.messages :
      (this.wire += bytes) > this.limits.wireBytes)) {
      this.dropped++;
      if (!this.blocked(this.version, now)) this.overload(bytes === null ? "messages" : "wireBytes", now);
      return false;
    }
    const inbound = bytes === null, key = inbound ? "messages" : "wireBytes";
    const credit = inbound ? "messageCredit" : "byteCredit", amount = inbound ? 1 : bytes;
    if (this[credit] < amount) {
      const left = (this.state.monthly[key] ?? Number.MAX_SAFE_INTEGER) - p[key];
      this.changed = true;
      if (amount - this[credit] > left) {
        p.exhausted = key;
        this.dropped++;
        return false;
      }
      const reserve = Math.min(left, Math.max(amount - this[credit], inbound ? 4096 : 4 * 1024 * 1024));
      p[key] += reserve;
      this[credit] += reserve;
    }
    this[credit] -= amount;
    return true;
  }
}

// No HTTP admin endpoint. The service binding uses getByName(venue) for
// assets, upgrades and operations, including after a code-only rollback.
export const guarded = (Host, land, release, native) => class extends Host {
  constructor(ctx, env) {
    super(ctx, env);
    this.pendingLand = 0;
    if (!native) ctx.blockConcurrencyWhile(async () => {
      await this.loadLandPolicy();
      if (this.budget.blocked()) this.disconnectLand();
    });
  }
  async loadLandPolicy() {
    const capacity = native ? undefined : this.homes?.scale.seats;
    this.budget = new Budget(land, release, native, await this.ctx.storage.get(KEY), Date.now(), capacity,
      native ? undefined : this.env.LAND_BUILDER);
  }
  disconnectLand() {
    if (native) {
      for (const p of [...this.sockets.values()]) {
        // The existing game protocol ends reconnects even when a proxy loses
        // the close code. This final control frame bypasses the data budget.
        super.send(p.ws, '{"t":"kick","reason":"land offline"}');
        this.drop(p, "land stopped");
        p.ws.serializeAttachment(null);
        if (p.ws.readyState === 1) p.ws.close(4013, "Land offline");
      }
    } else this.disconnectRoom();
  }
  saveBudget() {
    if (!this.budget.changed) return;
    this.budget.changed = false;
    return this.ctx.storage.put(KEY, this.budget.state);
  }
  async operate(command) {
    const status = () => {
      const report = this.budget.status(this.sockets.size, native ? null : this.listeners());
      if (!native && this.homes) report.scaling = this.homes.status();
      return report;
    };
    if (!command || command.action === "status") return status();
    // Serialize edits with the final admission check. A malformed operator
    // request never throws out of blockConcurrencyWhile and resets the room.
    const result = await this.ctx.blockConcurrencyWhile(async () => {
      let next;
      try { next = this.budget.change(command, this.sockets.size + this.pendingLand, native ? null : this.listeners()); }
      catch (err) { return { error: err.message }; }
      await this.ctx.storage.put(KEY, next);
      if (command.action === "monthly") this.budget.messageCredit = this.budget.byteCredit = 0;
      this.budget.state = next;
      this.budget.limits = { ...this.budget.max, ...next.limits };
      if (this.budget.blocked()) this.disconnectLand();
      return status();
    });
    if (result.error) throw Error(result.error);
    return result;
  }
  async reserve(kind, version, bytes = 0) {
    if (!["asset","visit","probe","bytes"].includes(kind) || !count(bytes) || !SHA.test(version)) return 403;
    if ((!native || kind === "visit") && version !== release) return 410;
    const code = this.budget.admit(kind, version, bytes, Date.now());
    await this.saveBudget();
    return code;
  }
  async assetResult(ok) {
    if (ok) this.budget.failures = 0;
    else this.budget.failure(Date.now());
    await this.saveBudget();
  }
  async fetch(request) {
    // A sealed migration target answers through its existing ownership gate,
    // even to a non-upgrade probe. It cannot accept connections or writes.
    if (native && this.gate && this.gate.phase !== "open") return super.fetch(request);
    if (request.headers.get("upgrade") !== "websocket") return reject(403);
    const budget = this.budget;
    budget.roll(Date.now());
    if (budget.blocked()) return reject(410);
    if (budget.state.mode === "drain") return reject(503);
    if (this.sockets.size + this.pendingLand >= budget.limits.seats) {
      budget.denied++;
      return reject(429);
    }
    const code = budget.admit("join", release, 0, Date.now());
    this.pendingLand++;
    try {
      await this.saveBudget();
      if (code !== 204) return reject(code);
      if (budget.blocked() || budget.state.mode !== "open") return reject(503);
      const response = await super.fetch(request);
      if (response.status >= 500) budget.failure(Date.now());
      if (response.status === 101) budget.failures = 0;
      if (response.status === 101 && budget.blocked()) {
        this.disconnectLand();
        return reject(503);
      }
      return response;
    } catch {
      budget.failure(Date.now());
      return reject(503);
    } finally {
      this.pendingLand--;
      await this.saveBudget();
    }
  }
  webSocketMessage(ws, data) {
    if (this.allowPacket(null)) return super.webSocketMessage(ws, data);
    // Monthly exhaustion triggers the same final offline notice as a stop.
    if (!this.budget.blocked()) ws.close(4012, "Land overloaded");
  }
  allowPacket(bytes) {
    const now = Date.now();
    const allowed = this.budget.packet(bytes, now);
    if (!allowed && this.budget.hostingBlocked(now)) queueMicrotask(() => this.disconnectLand());
    if (this.budget.changed) {
      this.saveBudget();
      // A send can be in the middle of broadcasting the roster.
      if (this.budget.state.period.exhausted) queueMicrotask(() => this.disconnectLand());
    }
    return allowed;
  }
  permitSend(data) {
    return !this.budget || this.allowPacket(size(data));
  }
  send(ws, data) {
    const packet = typeof data === "string" || data instanceof ArrayBuffer ? data : JSON.stringify(data);
    if (this.permitSend(packet)) super.send(ws, packet);
  }
};

// The service can also carry the previous immutable scene pair. Revocation
// follows its digest even while the new pair is current.
export async function serveNative(request, env, venue, current) {
  const url = new URL(request.url);
  const route = /^\/(?:current\.json|([a-f0-9]{64})\/(health|entry|scene\.(?:js|css)))$/.exec(url.pathname);
  if (!route || url.search) return reject(404);
  if (request.method !== "GET" && request.method !== "HEAD") return reject(405);
  const game = env.GAMES.getByName(venue), version = route[1] || current;
  try {
    if (route[2] === "health") return reject(await game.reserve("probe", version));
    if (route[2] === "entry") return reject(await game.reserve("visit", version));
    const status = await game.reserve("asset", version);
    if (status !== 204) return reject(status);
    const response = await env.ASSETS.fetch(request);
    if (response.status === 404) return reject(404);
    if (response.status !== 200) throw Error("Asset service unavailable");
    // Only small, operator-built native scripts and styles pass here.
    const body = request.method === "HEAD" ? null : await response.arrayBuffer();
    const code = await game.reserve("bytes", version, body?.byteLength || 0);
    if (code !== 204) return reject(code);
    await game.assetResult(true);
    return new Response(body, { headers: { "Cache-Control": "no-store" } });
  } catch {
    await game.assetResult(false).catch(() => {});
    return reject(503);
  }
}
