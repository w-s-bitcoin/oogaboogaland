// Make a separate offline fixture from OBL's portable build. Never edit the
// production sources, shipped HTML, registry or Worker. Fail on a changed seam.
import {crossingPilot} from "../player-sdk/assemble.mjs";
import {createHash} from "node:crypto";
import {readFileSync,writeFileSync} from "node:fs";
import {resolve} from "node:path";

const read=path=>readFileSync(new URL(path,import.meta.url),"utf8");
const hash=text=>"'sha256-"+createHash("sha256").update(text).digest("base64")+"'";
function once(text,needle,insert) {
  const i=text.indexOf(needle);
  if (i<0 || i!==text.lastIndexOf(needle)) throw new Error("Review local directory hook at "+needle);
  return text.slice(0,i)+insert+text.slice(i+needle.length);
}
export function buildDirectory(out,player,looks) {
  let page=read("../../oogaboogaland.html");
  const start=page.indexOf("<script>")+8,end=page.indexOf("</script>",start);
  if (start<8 || end<start) throw new Error("Missing OBL build");
  const original=page.slice(start,end);
  let script=original;
  function module(name,edit) {
    const marker="// ---- js/"+name+".js ----\n", at=script.indexOf(marker);
    if (at<0) throw new Error("Missing "+marker);
    const next=script.indexOf("\n// ---- js/",at+marker.length);
    const text=edit(read("../../src/js/"+name+".js")).replace(/<\/script/gi,"<\\/script");
    script=script.slice(0,at+marker.length)+text+(next<0 ? "" : script.slice(next));
  }
  module("pilot",crossingPilot);
  module("equipment",source=>once(source,
    "const applyLocal = (cave) => apply(cave, account && state.supported ? state.record : EMPTY);",
    `const applyLocal = cave=>apply(cave,state.record);
    BL.previewEquipment = value=>{ if (!adopt(value)) throw new Error("Invalid local equipment"); emit(); };`));
  module("minimap",source=>{
    source=once(source,"if (land?.href) {",
      "if (land?.preview) { closeFull(true); land.preview(); return; }\n        if (land?.href) {");
    source=once(source,'setLayer(home || "all");',
      'setLayer(home || "all"); BL.prepareDirectory(placesList,card,layersBar,owner?.id==="bifrost");');
    source=once(source,"const select = (kind, id, x, z) => { selected.kind = kind;",
      `const select = (kind, id, x, z) => {
      if (placesList.hasAttribute("data-directory") && kind === selected.kind && id === selected.id &&
          (kind === "poi" || kind === "land")) kind = "";
      selected.kind = kind;`);
    return once(source,"showCard(); markRows(); };",
      `if (placesList.hasAttribute("data-directory")) {
        markRows();
        BL.previewCard(placesList,card,layersBar,showCard);
      } else { showCard(); markRows(); }
    };`);
  });
  module("director",source=>once(source,"const cap = frameCap();",
    "if (BL.previewAway) { lastTime=now; return; }\n    const cap = frameCap();"));
  const handle=JSON.parse(player).character.handle;
  const route="debug=1&scene=bifrost&net=0&chain=0&pos=0&welcome=0&nosim=1&character="+encodeURIComponent(handle);
  const setup='history.replaceState(null,"",location.pathname+"?'+route+'");';
  const code=read("../player-sdk/crossing.js")+"\n"+read("directory.js");
  const css=read("directory.css");
  const fixture=read("directory.html").replace("BODY_DATA",player.toString("base64"))
    .replace("PROFILE_DATA",Buffer.from(JSON.stringify(looks)).toString("base64"));
  page=(page.slice(0,start)+script+page.slice(end))
    .replace(hash(original),()=>[hash(script),hash(setup),hash(code)].join(" "))
    .replace("style-src ","style-src "+hash(css)+" ")
    .replace("connect-src 'self' https: wss:","connect-src 'self'; frame-src 'self'")
    .replace("</head>",()=>"<style>"+css+"</style><script>"+setup+"</script></head>")
    .replace("</body>",()=>fixture+"<script>"+code+"</script></body>");
  if (!page.includes(hash(code)) || !page.includes("frame-src 'self'")) throw new Error("Review preview CSP");
  writeFileSync(resolve(out,"play/bifrost.html"),page);
}
