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

// These are technical ceilings. Operators can lower any of them, including to
// zero. Never change the arena's slot count or spend another land's allowance.
export function ceilings(land, native) {
  const seats = native ? land === "valhodl" ? 40 : 64 : 8;
  return { seats, ...(native ? {} : { voice: seats }), requests: 600, joins: seats * 6,
    assetBytes: 512 * 1024 * 1024, messages: seats * 80, wireBytes: seats * 256 * 1024 };
}

export class Budget {
  constructor(land, version, native, saved, now = Date.now()) {
    if (!SHA.test(version)) throw Error("Expected immutable release");
    this.land = land;
    this.version = version;
    this.max = ceilings(land, native);
    this.state = saved || initial(now);
    this.limits = { ...this.max, ...this.state.limits };
    this.second = -1;
    this.messages = this.wire = 0;
    this.denied = this.errors = this.dropped = 0;
    this.reason = "";
    this.failures = 0;
    this.changed = false;
  }
  current(now) {
    const w = this.state.window;
    if (w.minute < minute(now)) {
      this.state.window = windowFor(now);
      this.state.window.until = w.until;
    }
    return this.state.window;
  }
  blocked(version = this.version) {
    return this.state.mode === "stop" || this.state.revoked.includes(this.version) || this.state.revoked.includes(version);
  }
  status(players, voice, now = Date.now()) {
    const w = this.current(now);
    return { land: this.land, release: this.version, revision: this.state.revision,
      mode: this.state.mode, revoked: this.state.revoked.slice(), limits: { ...this.limits },
      available: !this.blocked(), admitting: !this.blocked() && this.state.mode === "open" && w.until <= now &&
        players < this.limits.seats && w.joins < this.limits.joins,
      players, voice, usage: { ...w }, denied: this.denied, errors: this.errors, dropped: this.dropped, reason: this.reason };
  }
  change(command, players, voice) {
    const { land, release, revision, action, limits, version } = command;
    const state = this.state;
    if (this.land !== land || this.version !== release || revision !== state.revision) throw Error("Stale land command");
    const next = structuredClone(state);
    if (action === "limits") {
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
      next.mode = action;
    } else throw Error("Unknown land command");
    next.revision++;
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
    let status = 0;
    if (this.blocked(version)) status = 410;
    else if (kind === "probe") return 204;
    else if (this.state.mode === "drain") status = 503;
    else if (w.until > now) status = 429;
    else if (kind === "join" ? w.joins >= this.limits.joins :
        (kind !== "bytes" && w.requests >= this.limits.requests) || bytes > this.limits.assetBytes - w.bytes) {
      this.overload(kind, now);
      status = 429;
    }
    if (status) { this.denied++; return status; }
    if (kind === "join") w.joins++;
    else { if (kind !== "bytes") w.requests++; w.bytes += bytes; }
    this.changed = true;
    return 204;
  }
  packet(bytes, now) {
    const second = Math.floor(now / 1000);
    if (second !== this.second) { this.messages = this.wire = 0; this.second = second; }
    if (this.blocked() || (bytes === null ? ++this.messages > this.limits.messages :
      (this.wire += bytes) > this.limits.wireBytes)) {
      this.dropped++;
      if (!this.blocked()) this.overload(bytes === null ? "messages" : "wireBytes", now);
      return false;
    }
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
    this.budget = new Budget(land, release, native, await this.ctx.storage.get(KEY));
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
    const status = () => this.budget.status(this.sockets.size, native ? null : this.listeners());
    if (!command || command.action === "status") return status();
    // Serialize edits with the final admission check. A malformed operator
    // request never throws out of blockConcurrencyWhile and resets the room.
    const result = await this.ctx.blockConcurrencyWhile(async () => {
      let next;
      try { next = this.budget.change(command, this.sockets.size + this.pendingLand, native ? null : this.listeners()); }
      catch (err) { return { error: err.message }; }
      await this.ctx.storage.put(KEY, next);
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
    if (this.budget.packet(null, Date.now())) return super.webSocketMessage(ws, data);
    this.saveBudget();
    ws.close(4012, "Land overloaded");
  }
  permitSend(data) {
    if (!this.budget || this.budget.packet(size(data), Date.now())) return true;
    this.saveBudget();
    return false;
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
