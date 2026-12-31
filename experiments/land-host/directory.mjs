// The account build starts the regular OBL account lookup. Only offline pages
// install a local character, use debug mode and switch the account lookup off.
import {createHash} from "node:crypto";
import {mkdirSync,readFileSync,writeFileSync} from "node:fs";
import {resolve} from "node:path";
import {versionSource} from "../player-sdk/assemble.mjs";

const read=path=>readFileSync(new URL(path,import.meta.url),"utf8");
const hash=text=>"'sha256-"+createHash("sha256").update(text).digest("base64")+"'";
const data=value=>Buffer.from(JSON.stringify(value)).toString("base64");
export function buildDirectory(out,player,{pets,movements,second=false},releases,travel=false,voiceTest=false,chamber,liveTest=false) {
  const accounts=player===null;
  if (liveTest && (accounts || !travel || new URL(chamber).hostname!=="127.0.0.1"))
    throw Error("Local Go Live needs a loopback fixture");
  const voice=travel && releases.some(r=>r.voice);
  // Worklet modules use script-src. Pin this chamber file alongside the
  // inline hashes without opening up the rest of the site's scripts.
  const worklet=voice ? new URL("/land-voice.js",chamber).href+" " : "";
  if (voice && !second) writeFileSync(resolve(out,"play/land-voice.js"),read("../player-sdk/land-voice.js"));
  const tone=voiceTest && !accounts ? (second ? 750 : 500) : 0;
  const route=accounts ? "scene=bifrost&chain=0&mempool=0&rate=0&oogatron=0&repos=0&welcome=0" :
    "debug=1&scene=bifrost&net=0&chain=0&pos=0&welcome=0&nosim=1&character="+encodeURIComponent(JSON.parse(player).character.handle)+(liveTest ? "&chats=fixture" : "");
  const setup=second ? 'const landStart=location.pathname;history.replaceState(null,"","/second.html?'+route+'");' :
    'const landStart=location.hash.slice(1);history.replaceState(null,"",(location.pathname==="/" ? "/index.html" : location.pathname)+"?'+route+'");';
  const {code,css,fixture}=directoryParts(releases,{player,pets,movements,second,travel,voice,tone,liveTest});
  const frames=travel ? releases.map(row=>row.origin+"/"+row.file).join(" ") : "'self'";
  const rooms=releases.filter(row=>row.roomURL).map(row=>" "+row.roomURL).join("");
  const page=read("../../oogaboogaland.html")
    .replace("script-src ","script-src "+worklet+hash(setup)+" "+hash(code)+" ")
    .replace("style-src ","style-src "+hash(css)+" ")
    .replace("connect-src 'self' https: wss:","connect-src 'self'"+rooms+"; frame-src "+frames)
    .replace("</head>",()=>"<style>"+css+"</style><script>"+setup+"</script></head>")
    .replace("</body>",()=>fixture+"<script>"+code+"</script></body>");
  if (!page.includes(hash(code)) || !page.includes("frame-src "+frames) || !page.includes("BL.landHost?.entries"))
    throw new Error("Rebuild OBL and check the offline policy before packaging the directory");
  if (second) {
    if (accounts || !travel) throw new Error("Only local travel can supply a second fixture");
    writeFileSync(resolve(out,"play/second.html"),page);
    return;
  }
  writeFileSync(resolve(out,"play/bifrost.html"),page);
  writeFileSync(resolve(out,"play/index.html"),page);
  directoryRoutes(resolve(out,"play"),releases,"/bifrost.html");
}

// Both sites use the same UI, player and room protocols. Only the offline
// demo installs a local player, test audio or a mock chat.
export function directoryParts(releases,{player=null,pets,movements,second,travel=true,voice,tone=0,liveTest,island=false}) {
  const accounts=player===null;
  const code=[versionSource,read("../player-sdk/crossing.js"),read("../player-sdk/land-routes.js"),
    read("../player-sdk/land-host.js"),travel ? read("../../worker/src/land-wire.js").replaceAll("export ","")+"\n"+
      read("shell.js")+"\n"+read("broadcast.js")+"\n"+
      (liveTest ? read("live-fixture.js")+"\nBL.landChatFixture=landChatFixture("+second+");\n" : "")+
      (tone && releases.some(r=>r.shell) ? read("link-fixture.js")+"\n" : "")+
      (voice ? "const landTestTone="+tone+";\n"+read("voice-panel.js")+"\n" : "")+
      read("duel-panel.js")+"\n"+read("../../worker/src/land/peer.js")+"\n"+read("room-client.js")+"\n"+read("travel.js") : "",
    accounts ? "const landIsland="+island+";\n"+read("accounts.js") : read("directory.js")].join("\n");
  const css=read("directory.css")+read("../player-sdk/crossing.css")+(travel ? read("travel.css") : "");
  const markup=read("directory.html").replace("<!-- CROSSING -->",read("../player-sdk/crossing.html"));
  const directory=accounts ? markup.slice(markup.indexOf('<script type="application/octet-stream" id="land-releases">')) :
    markup.replace("BODY_DATA",player.toString("base64")).replace("PROFILE_DATA",data({pets,movements,second}));
  const fixture=(travel ? read("travel.html") : "")+directory.replace("LAND_DATA",data(releases));
  return {code,css,fixture};
}

export function directoryRoutes(out,releases,chamber) {
  // Plain static servers can resolve fresh visits and reloads without a rewrite rule.
  // A stale redirect can only request a slug from the current chamber's catalog.
  for (const slug of ["",...releases.map(row=>row.slug || row.id)]) {
    const dir=resolve(out,"x",slug);
    mkdirSync(dir,{recursive:true});
    writeFileSync(resolve(dir,"index.html"),'<!doctype html><html lang="en"><meta charset="utf-8">'+
      '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; base-uri \'none\'">'+
      '<link rel="icon" href="data:,">'+
      '<meta http-equiv="refresh" content="0;url='+chamber+'#/x/'+slug+'">'+
      '<title>₿IFRÖST</title><a href="'+chamber+'#/x/'+slug+'">Open ₿IFRÖST</a></html>\n');
  }
}
