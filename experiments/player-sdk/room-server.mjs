// Server-side adapter for builders with their own sign-in and WebSocket
// server. Make one per installed release and room, never one per visitor.
import {LandRoster, PROTOCOL} from "../../worker/src/land-room.js";
import {randomToken} from "../../worker/src/crypto.js";
import {landVerifier} from "../../worker/src/land-identity.js";
import {primaryCombat as defaultCombat} from "./versions.mjs";
export {PROTOCOL};

export function createLandRoom({duelArena=null,voice=false,primaryCombat=defaultCombat}={}) {
  const roster=new LandRoster(duelArena,voice,primaryCombat);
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
      if (roster.voice) socket.binaryType="arraybuffer";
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

// The verified adapter has no join(socket, visitor) path. Only a verified
// proof for this socket can fill the seat. Sweep once a second, even at idle.
export async function createVerifiedLandRoom({issuer,release,publicKey}) {
  const verify=await landVerifier(publicKey,issuer,release);
  const roster=new LandRoster(release.duels,release.voice,release.primaryCombat), sockets=new Map();
  function forget(socket) {
    const connection=sockets.get(socket);
    if (!connection) return;
    sockets.delete(socket);
    connection.abort.abort();
    roster.leave(socket);
  }
  function drop(socket) {
    forget(socket);
    socket.close(4004,"Visit ended");
  }
  function challenge(socket,state) {
    state.nonce=randomToken();
    socket.send(JSON.stringify({type:"identify",challenge:state.nonce}));
  }
  async function receive(socket,state,data) {
    if (Date.now()>=state.until || (typeof data==="string" ? data.length>8192 :
        !state.joined || !roster.voice || !(data instanceof ArrayBuffer))) return drop(socket);
    if (state.nonce && typeof data==="string" && data.startsWith("{")) {
      const packet=JSON.parse(data);
      if (packet?.type==="identity") {
        // Consume before waiting for Web Crypto. No shared replay cache or
        // credential in the URL, subprotocol, roster or socket attachment.
        const nonce=state.nonce;
        state.nonce=null;
        state.verifying=true;
        const who=await verify(packet,nonce);
        if (!sockets.has(socket)) return;
        if (!who || socket.readyState!==1 || Date.now()>=state.until) return drop(socket);
        const seat=roster.seats.get(socket);
        if (state.joined) {
          if (!seat || who.subject!==seat.owner || who.handle!==seat.handle || who.revision!==seat.digest)
            return drop(socket);
          socket.send('{"type":"renewed"}');
        } else {
          const visitor={owner:who.subject,handle:who.handle,digest:who.revision};
          if (!roster.join(socket,visitor)) return forget(socket);
          state.joined=true;
        }
        state.until=who.expires;
        state.verifying=false;
        return;
      }
    }
    if (!state.joined) return drop(socket);
    roster.message(socket,data);
  }
  return {
    accept(socket) {
      if (sockets.size>=16) { socket.close(4002,"Room full"); return; }
      if (roster.voice) socket.binaryType="arraybuffer";
      const state={abort:new AbortController(),until:Date.now()+12000,joined:false,verifying:false};
      const options={signal:state.abort.signal};
      sockets.set(socket,state);
      socket.addEventListener("close",()=>forget(socket),options);
      socket.addEventListener("error",()=>forget(socket),options);
      socket.addEventListener("message",event=>{
        receive(socket,state,event.data).catch(()=>drop(socket));
      },options);
      challenge(socket,state);
    },
    sweep() {
      const now=Date.now();
      for (const [socket,state] of sockets) {
        if (now>=state.until || socket.readyState!==1) drop(socket);
        else if (state.joined && !state.nonce && !state.verifying && state.until-now<=15000)
          challenge(socket,state);
      }
      roster.sweep(now);
    }
  };
}
