// Independent process with only the pinned public key and reviewed releases.
// The same adapter can run behind a builder's own WebSocket upgrade route.
import {createVerifiedLandRoom,PROTOCOL} from "../player-sdk/room-server.mjs";
const {issuer,releases,publicKey}=JSON.parse(await new Response(Deno.stdin.readable).text());
const {hostname,port,host}=new URL(releases[0].roomURL);
if (hostname!=="127.0.0.1") throw new Error("Only loopback is allowed for test identities");
const rooms=new Map();
for (const release of releases) {
  const room=await createVerifiedLandRoom({issuer,release,publicKey});
  rooms.set(new URL(release.roomURL).pathname,room);
}
setInterval(()=>{for (const room of rooms.values()) room.sweep();},1000);
Deno.serve({hostname,port:Number(port)},request=>{
  const url=new URL(request.url), room=rooms.get(url.pathname);
  if (!room || url.search || request.method!=="GET" || request.headers.get("host")!==host ||
      request.headers.get("origin")!==issuer || request.headers.get("upgrade")?.toLowerCase()!=="websocket" ||
      request.headers.get("sec-websocket-protocol")!==PROTOCOL)
    return new Response(null,{status:403});
  const {socket,response}=Deno.upgradeWebSocket(request,{protocol:PROTOCOL});
  socket.onopen=()=>room.accept(socket);
  return response;
});
