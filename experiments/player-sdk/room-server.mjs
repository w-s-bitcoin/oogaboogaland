// Server-side adapter for builders with their own sign-in and WebSocket
// server. Make one per installed release and room, never one per visitor.
import {LandRoster, PROTOCOL} from "../../worker/src/land-room.js";
export {PROTOCOL};

export function createLandRoom({duelArena=null}={}) {
  const roster=new LandRoster(duelArena);
  return {
    // Only pass the result of the operator's own authentication. Project
    // public fields explicitly so internal flags and session data stay out.
    join(socket,{subject,handle,revision=null}) {
      if (typeof subject!=="string" || !subject || subject.length>128 ||
          typeof handle!=="string" || !/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(handle) ||
          (revision!==null && (typeof revision!=="string" || !/^[0-9a-f]{64}$/.test(revision)))) {
        socket.close(4004,"Invalid visitor");
        return;
      }
      if (!roster.join(socket,{owner:subject,handle,digest:revision})) return;
      const message=event=>roster.message(socket,event.data);
      function leave() {
        socket.removeEventListener("message",message);
        socket.removeEventListener("close",leave);
        socket.removeEventListener("error",leave);
        roster.leave(socket);
      }
      socket.addEventListener("message",message);
      socket.addEventListener("close",leave);
      socket.addEventListener("error",leave);
    },
    sweep() { roster.sweep(Date.now()); }
  };
}
