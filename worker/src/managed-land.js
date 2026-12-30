// The only tenant-controlled bytes are a reviewed, inert R2 object. This
// Worker and its room always run operator code. Core owns session checks.
import { DurableObject } from "cloudflare:workers";
import { LandRoom } from "./land-room.js";
import { guarded } from "./land-operations.js";

const SWITCHES = "room-switches";

export function managedRoom(id, version, Motion, Homes) {
  class Room extends DurableObject {
    constructor(ctx, env) {
      super(ctx, env);
      this.motion = Motion && new Motion(ctx, env);
      this.homes = Homes && new Homes(this, env);
      this.live = new LandRoom(ctx, env, this, version);
      if (this.homes) ctx.blockConcurrencyWhile(async () => {
        this.switches = await ctx.storage.get(SWITCHES);
        if (this.switches && !this.recoverFlags()) this.saveFlags(0);
      });
    }
    // Only the public switch mask can outlive this coordinator. A switch
    // change and the existing lease alarm are the only checkpoint writers.
    recoverFlags() {
      const saved = this.switches;
      return saved?.version === version && saved.until > Date.now() ? saved.flags : 0;
    }
    saveFlags(flags) {
      if (!this.homes || (!flags && !this.switches)) return;
      this.switches = flags ? { version, flags, until: Date.now() + 60000 } : null;
      this.ctx.waitUntil(flags ? this.ctx.storage.put(SWITCHES, this.switches) : this.ctx.storage.delete(SWITCHES));
    }
    get sockets() { return this.live.room.seats; }
    listeners() {
      let n = 0;
      for (const seat of this.sockets.values()) if (seat.chat) n++;
      return n;
    }
    disconnectRoom() {
      this.live.room.takeArrivals();
      this.saveFlags(0);
      this.homes?.views.clear();
      for (const [ws, seat] of this.sockets) {
        this.motion?.release(seat.motion);
        ws.serializeAttachment?.(null);
        ws.close(4013, "Land offline");
      }
      this.sockets.clear();
    }
    fetch(request) {
      if (this.motion && this.ctx.id.name !== id) return denied(403);
      if (this.homes && request.headers.get("x-land-roster") !== String(this.homes.scale.roster)) return denied(409);
      if (request.headers.get("x-land-release") !== version) return denied(410);
      return this.live.fetch(request);
    }
    webSocketMessage(ws, data) { return this.live.webSocketMessage(ws, data); }
    webSocketClose(ws) { return this.live.webSocketClose(ws); }
    webSocketError(ws) { return this.live.webSocketError(ws); }
    alarm() {
      if (this.sockets.size) this.saveFlags(this.live.room.flags);
      else if (this.recoverFlags()) return this.ctx.storage.setAlarm(this.switches.until);
      else this.saveFlags(0);
      return this.live.alarm();
    }
  }
  return guarded(Room, id, version, false);
}

const denied = status => new Response(null, { status, headers: { "Cache-Control": "no-store" } });
export function managedAssets({ id, file, origin, version, bytes, headers }) {
  return { async fetch(request, env) {
    if (request.url !== origin + "/" + file) return denied(404);
    if (!["HEAD","GET"].includes(request.method)) return denied(405);
    if (request.headers.get("sec-fetch-dest") !== "iframe" || request.headers.has("cookie") ||
        request.headers.has("authorization")) return denied(403);
    const room = env.ROOM.getByName(id);
    const head = request.method === "HEAD";
    try {
      const status = await room.reserve("asset", version, head ? 0 : bytes);
      if (status !== 204) return denied(status);
      const object = head ? await env.PACKAGE.head(file) : await env.PACKAGE.get(file);
      if (object?.size !== bytes || object.checksums.toJSON().sha256 !== version) {
        if (!head && object) await object.body.cancel();
        throw Error("Unverified package");
      }
      await room.assetResult(true);
      return new Response(head ? null : object.body, { headers });
    } catch {
      await room.assetResult(false).catch(() => {});
      return denied(503);
    }
  } };
}
