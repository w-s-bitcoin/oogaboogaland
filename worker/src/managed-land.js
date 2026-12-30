// The only tenant-controlled bytes are a reviewed, inert R2 object. This
// Worker and its room always run operator code. Core owns session checks.
import { DurableObject } from "cloudflare:workers";
import { LandRoom } from "./land-room.js";
import { guarded } from "./land-operations.js";
import { landMaxSeats } from "./land-wire.js";

export function managedRoom(id, version, Motion, Homes) {
  class Room extends DurableObject {
    constructor(ctx, env) {
      super(ctx, env);
      this.motion = Motion && new Motion(ctx, env);
      this.homes = Homes && new Homes(this, env);
      this.live = new LandRoom(ctx, env, this, version);
    }
    get sockets() { return this.live.room.seats; }
    listeners() {
      let n = 0;
      for (const seat of this.sockets.values()) if (seat.chat) n++;
      return n;
    }
    disconnectRoom() {
      for (const [ws, seat] of this.sockets) {
        this.motion?.release(seat.motion);
        ws.serializeAttachment?.(null);
        ws.close(4013, "Land offline");
      }
      this.sockets.clear();
    }
    fetch(request) {
      if (this.motion && this.ctx.id.name !== id) return denied(403);
      if (this.homes && request.headers.get("x-land-roster") !== String(landMaxSeats)) return denied(409);
      if (request.headers.get("x-land-release") !== version) return denied(410);
      return this.live.fetch(request);
    }
    webSocketMessage(ws, data) { return this.live.webSocketMessage(ws, data); }
    webSocketClose(ws) { return this.live.webSocketClose(ws); }
    webSocketError(ws) { return this.live.webSocketError(ws); }
    alarm() { return this.live.alarm(); }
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
