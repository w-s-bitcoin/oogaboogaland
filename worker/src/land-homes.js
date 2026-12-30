// One private WebSocket per occupied home. The coordinator holds the
// roster and meters each recipient. A home owns the real player sockets.
// Keys are monotonically assigned within a link, never recycled on leave.
import { DurableObject } from "cloudflare:workers";
import { homeSize, landScale } from "./land-scaling.js";
import { LandViews } from "./land-views.js";
import { landVoiceBytes } from "./land-wire.js";
import { PROTOCOL } from "./land-room.js";

const name = n => "land-home-" + n;
const denied = status => new Response(null, { status });
const upgrade = (socket, publicLink) => new Response(null, { status: 101, webSocket: socket,
  headers: publicLink ? { "Sec-WebSocket-Protocol": PROTOCOL } : {} });

// Voice stays binary. The private envelope is stripped before delivery.
// One identical frame crosses each private link at most once per broadcast.
function packet(keys, data) {
  if (typeof data === "string") return JSON.stringify([keys, data]);
  const bytes = new Uint8Array(1 + 4 * keys.length + landVoiceBytes);
  bytes[0] = keys.length;
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < keys.length; i++) view.setUint32(1 + 4*i, keys[i]);
  bytes.set(new Uint8Array(data), 1 + 4 * keys.length);
  return bytes.buffer;
}

function unpack(data) {
  if (typeof data === "string") return JSON.parse(data);
  const view = new DataView(data), count = view.getUint8(0);
  if (!count || count > homeSize || data.byteLength !== 1 + 4*count + landVoiceBytes) throw Error("Bad home frame");
  const keys = [];
  for (let i = 0; i < count; i++) keys.push(view.getUint32(1 + 4*i));
  return [keys, data.slice(1 + 4*count)];
}

// No service binding from Core and no public entrypoint. A replacement
// coordinator starts a new link. Old clients must obtain fresh grants.
export class LandSocketHome extends DurableObject {
  clients = new Map();
  link = null;
  fetch(request) {
    const h = request.headers, epoch = h.get("x-epoch");
    if (h.get("upgrade") !== "websocket" || !epoch || this.ctx.id.name !== name(Number(h.get("x-home"))))
      return denied(403);
    const [client, server] = Object.values(new WebSocketPair());
    // Both legs carry voice. The room and the envelope reader consume
    // ArrayBuffers synchronously, just like the island relay.
    server.binaryType = "arraybuffer";
    if (request.url === "https://internal/link") {
      this.shutdown();
      this.epoch = epoch;
      this.link = server;
      server.accept();
      server.addEventListener("message", e => {
        if (server !== this.link) return;
        const [keys, data, code, reason] = unpack(e.data);
        for (const k of keys) {
          const ws = this.clients.get(k);
          if (!ws) continue;
          if (data === null) {
            this.clients.delete(k);
            ws.close(code, reason);
          } else if (ws.readyState === 1) {
            if (ws.bufferedAmount > 262144) ws.close(4012, "Slow connection");
            else ws.send(data);
          }
        }
      });
      const end = () => { if (server === this.link) this.shutdown(); };
      server.addEventListener("close", end);
      server.addEventListener("error", end);
      return upgrade(client, false);
    }

    const key = Number(h.get("x-key")), link = this.link;
    if (request.url !== "https://internal/join" || epoch !== this.epoch || link?.readyState !== 1 ||
        !Number.isInteger(key) || key <= 0 || key > 0xffffffff || this.clients.has(key) ||
        this.clients.size >= homeSize) return denied(503);
    this.clients.set(key, server);
    server.accept();
    const gone = () => {
      if (link !== this.link || this.clients.get(key) !== server) return;
      this.clients.delete(key);
      if (link.readyState === 1) link.send(JSON.stringify([[key], null]));
    };
    server.addEventListener("close", gone);
    server.addEventListener("error", gone);
    server.addEventListener("message", e => {
      if (this.clients.get(key) !== server || link.readyState !== 1) return;
      if (typeof e.data === "string" ? e.data.length > 8192 : e.data.byteLength !== landVoiceBytes) {
        server.close(4003, "Invalid room message");
        return;
      }
      if (link.bufferedAmount > 1048576) server.close(4012, "Land overloaded");
      else link.send(packet([key], e.data));
    });
    return upgrade(client, true);
  }
  shutdown() {
    const link = this.link;
    this.link = null;
    if (link?.readyState === 1) link.close(1000);
    for (const ws of this.clients.values()) if (ws.readyState === 1) ws.close(4012, "Home disconnected");
    this.clients.clear();
  }
}

class Home {
  clients = new Map();
  next = 0;
  pending = null;
  constructor(pool, index) {
    this.pool = pool;
    this.index = index;
    this.epoch = crypto.randomUUID();
    this.ready = this.connect();
  }
  request(op, key) {
    const stub = this.pool.env.LAND_HOMES.getByName(name(this.index));
    return stub.fetch("https://internal/" + op, { headers: { upgrade: "websocket",
      "x-home": String(this.index), "x-epoch": this.epoch, "x-key": String(key) } });
  }
  async connect() {
    const response = await this.request("link", 0);
    if (!response.webSocket) throw Error("Land home unavailable");
    const ws = this.link = response.webSocket;
    ws.binaryType = "arraybuffer";
    ws.accept();
    ws.addEventListener("message", e => {
      const [[key], data] = unpack(e.data);
      const socket = this.clients.get(key);
      if (!socket) return;
      if (data === null) this.drop(key);
      else this.pool.host.webSocketMessage(socket, data);
    });
    ws.addEventListener("close", () => this.end());
    ws.addEventListener("error", () => this.end());
  }
  end() {
    if (this.pool.homes.get(this.index) !== this) return;
    this.pool.homes.delete(this.index);
    this.pending = null;
    if (this.link?.readyState === 1) this.link.close(1000);
    for (const socket of this.clients.values()) {
      socket.readyState = 3;
      this.pool.host.live.room.lost(socket);
    }
    this.clients.clear();
  }
  drop(key, code, reason) {
    const socket = this.clients.get(key);
    if (!socket) return;
    this.clients.delete(key);
    socket.readyState = 3;
    if (code && this.link?.readyState === 1) this.link.send(JSON.stringify([[key], null, code, reason]));
    // The roster may already be closing this seat as part of a broadcast.
    queueMicrotask(() => {
      if (this.pool.host.sockets.has(socket)) this.pool.host.webSocketClose(socket);
      if (!this.clients.size) this.end();
    });
  }
  send(key, data) {
    if (!this.clients.has(key)) return;
    if (this.pending?.data !== data) {
      this.flush();
      this.pending = { keys: [], data };
      queueMicrotask(() => this.flush());
    }
    this.pending.keys.push(key);
  }
  flush() {
    const p = this.pending;
    if (!p) return;
    this.pending = null;
    if (this.link.readyState !== 1 || this.link.bufferedAmount > 1048576) return this.end();
    this.link.send(packet(p.keys, p.data));
  }
  async open(accept) {
    const key = ++this.next;
    if (key > 0xffffffff) return denied(503);
    const socket = { readyState: 1, send: data => this.send(key, data),
      close: (code, reason) => this.drop(key, code, reason) };
    // Reserve synchronously so concurrent upgrades count against this home.
    this.clients.set(key, socket);
    let joined = false;
    try {
      await this.ready;
      const response = await this.request("join", key);
      if (!response.webSocket || !this.clients.has(key)) return denied(503);
      const accepted = await accept({ server: socket, response });
      joined = accepted.status === 101;
      return accepted;
    } finally {
      if (!joined) this.drop(key, 4012, "Visit unavailable");
    }
  }
}

export class LandHomes {
  homes = new Map();
  constructor(host, env) {
    this.host = host;
    this.env = env;
    this.scale = landScale(env);
    this.views = new LandViews(this.scale.seats);
  }
  open(accept) {
    const pool = Array.from({ length: this.scale.count }, (_, i) =>
      ({ owner: i+1, seats: this.homes.get(i+1)?.clients.size || 0 }));
    const n = this.scale.place(pool, {});
    if (!n) return denied(429);
    if (!this.homes.has(n)) this.homes.set(n, new Home(this, n));
    return this.homes.get(n).open(accept);
  }
  status() {
    const owners = new Set();
    for (const seat of this.host.sockets.values()) owners.add(seat.motion.owner);
    return { homes: this.homes.size, owners: owners.size, maximum: this.scale.count };
  }
}
