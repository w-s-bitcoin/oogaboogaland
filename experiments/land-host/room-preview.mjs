// Deno's native WebSocket upgrade keeps this optional loopback fixture free
// of third-party networking code. Only the Node builder supplies identities.
import { createHash } from "node:crypto";
import { createLandRoom, PROTOCOL } from "../player-sdk/room-server.mjs";
import { roomProof } from "../../worker/src/land-room.js";
import { localAdmissions, travelFiles } from "./travel-server.mjs";

const { origin, releases, players } = JSON.parse(await new Response(Deno.stdin.readable).text());
const { hostname, port, host } = new URL(origin);
if (hostname !== "127.0.0.1") throw new Error("Only a loopback preview may use fixture visitors");
const files = travelFiles(Deno.args[0], releases);
for (const body of players) {
  if (body.character.generated) continue;
  const text = JSON.stringify(body);
  files.set("/_travel/body/"+createHash("sha256").update(text).digest("hex"),text);
}
files.set("/second.html", Deno.readFileSync(Deno.args[0]+"/second.html"));
for (const path of files.keys()) if (path.startsWith("/x/")) files.set("/second"+path,files.get("/second.html"));
const admissions = players.map(body => localAdmissions(releases, body));
const rooms = new Map();
for (const release of releases) {
  if (!release.rooms) continue;
  rooms.set(release.id, { release, roster: createLandRoom({duelArena:release.duels,voice:release.voice,primaryCombat:release.primaryCombat}) });
  const path = "/x/"+(release.slug || release.id);
  console.log("Local player 1",origin+path,"\nLocal player 2",origin+"/second"+path);
}
setInterval(() => {
  for (const { roster } of rooms.values()) roster.sweep();
}, 1000);

function reply(status, data = null, type = "text/plain") {
  return new Response(data,{status,headers:{
    "Content-Type":type+"; charset=utf-8", "Cache-Control":"no-store",
    "X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer",
    "Content-Security-Policy":"frame-ancestors 'none'"
  }});
}
function admit(op, data) {
  for (const accept of admissions) {
    const valid = accept(op,data);
    if (valid) return valid;
  }
}
function connect(request, id) {
  const room = rooms.get(id), proof = roomProof(request.headers.get("sec-websocket-protocol"));
  if (!room || !proof) return reply(403);
  const { release, roster } = room;
  const who = admit("room",{ ...release, path:"/x/"+(release.slug || id), ...proof });
  if (!who) return reply(403);
  const {socket,response} = Deno.upgradeWebSocket(request,{protocol:PROTOCOL});
  socket.onopen = () => roster.join(socket,who);
  return response;
}
Deno.serve({hostname,port:Number(port)},async request=>{
  const url = new URL(request.url);
  if (request.headers.get("host")!==host || url.origin!==origin) return reply(403);
  if (request.method==="GET" && files.has(url.pathname)) return reply(200,files.get(url.pathname),
    url.pathname==="/land-voice.js" ? "text/javascript" : url.pathname.startsWith("/_travel/body/") ? "application/json" : "text/html");
  if (request.headers.get("origin")!==origin || url.search) return reply(403);
  const route = /^\/_travel\/(request|exchange|room-request|room\/([a-z0-9-]+))$/.exec(url.pathname);
  if (!route) return reply(404);
  if (route[2] && request.method==="GET" && request.headers.get("upgrade")?.toLowerCase()==="websocket")
    return connect(request,route[2]);
  if (route[2] || request.method!=="POST" || request.headers.get("content-type")!=="application/json") return reply(403);
  try {
    const length = Number(request.headers.get("content-length"));
    if (!(length>0 && length<=2048)) return reply(413);
    const result = admit(route[1],await request.json());
    return result ? reply(200,JSON.stringify(result),"application/json") : reply(403);
  } catch { return reply(400); }
});
