// Independent process with only the pinned public key and reviewed releases.
// The same adapter can run behind a builder's own WebSocket upgrade route.
import {createVerifiedLandRoom,PROTOCOL} from "../player-sdk/room-server.mjs";
// The standalone launcher reserves an ephemeral port and keeps stdin open
// for its lifetime. Only public verification material reaches this process.
const starter=Deno.args[0]==="--starter";
const {issuer,releases,publicKey}=JSON.parse(starter ? Deno.args[1] : await new Response(Deno.stdin.readable).text());
const {hostname,port}=starter ? {hostname:"127.0.0.1",port:0} : new URL(releases[0].roomURL);
if (hostname!=="127.0.0.1") throw new Error("Only loopback is allowed for test identities");
const rooms=new Map();
let host;
const server=Deno.serve({hostname,port:Number(port),onListen(){}},request=>{
  const url=new URL(request.url), room=rooms.get(url.pathname);
  if (!room || url.search || request.method!=="GET" || request.headers.get("host")!==host ||
      request.headers.get("origin")!==issuer || request.headers.get("upgrade")?.toLowerCase()!=="websocket" ||
      request.headers.get("sec-websocket-protocol")!==PROTOCOL)
    return new Response(null,{status:403});
  const {socket,response}=Deno.upgradeWebSocket(request,{protocol:PROTOCOL});
  socket.onopen=()=>room.accept(socket);
  return response;
});
host=hostname+":"+server.addr.port;
for (const release of releases) {
  if (starter) release.roomURL="ws://"+host+"/room/"+release.id;
  const room=await createVerifiedLandRoom({issuer,release,publicKey});
  rooms.set(new URL(release.roomURL).pathname,room);
}
setInterval(()=>{for (const room of rooms.values()) room.sweep();},1000);
if (starter) {
  console.log(server.addr.port);
  await Deno.stdin.readable.getReader().read();
  Deno.exit();
}
