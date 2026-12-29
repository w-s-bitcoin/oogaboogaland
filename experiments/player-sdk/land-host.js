// OBL side. A route may select a reviewed slug. Only the host supplies the frame and visitor.
function installOogaLands(BL, releases, omitted=[], start="") {
  const replaced=new Set(omitted);
  const installed=releases.filter(release=>{
    const site=BL.caveDirectory.registry.entries.find(row=>row.id===release.id);
    if (site && (site.status!=="open" || site.repository!==release.repository)) return false;
    replaced.add(release.id);
    return true;
  });
  const dialog=document.getElementById("land-visit"), back=document.getElementById("land-back");
  const status=document.getElementById("land-loading");
  const routes=landRoutes(BL,installed,start,leave);
  let active=null;
  function close(view,departing=false) {
    const visit=active;
    if (!visit) return;
    active=null;
    clearTimeout(visit.timer);
    visit.stop?.();
    visit.port?.close();
    visit.frame.remove();
    visit.releaseSound();
    dialog.close();
    visit.pilot.setActive(true);
    if (!adoptOogaView(visit.pilot,view)) adoptOogaView(visit.pilot,visit.entry.view);
    document.getElementById("scene").focus({preventScroll:true});
    routes.closed(departing);
  }
  function fail() {
    close();
    BL.hud.toast("Couldn’t open the land. Your Ooga is still in ₿IFRÖST.");
  }
  function leave() {
    if (!active) return;
    if (!active.ready || active.leaving) { close(); return; }
    // Never depend on cooperation from the game to release the visitor.
    active.leaving=true;
    active.timer=setTimeout(close,500);
    active.port.postMessage({op:"leave"});
  }
  back.onclick=leave;
  dialog.oncancel=e=>{ e.preventDefault(); leave(); };
  function visit(pilot,release) {
    if (active) return;
    const handle=pilot?.player?.traits.name;
    if (!handle || !BL.characters.get(handle)?.baked) {
      BL.hud.toast("Choose a published Ooga before visiting this land.");
      return;
    }
    const frame=document.createElement("iframe");
    frame.title=release.name;
    frame.sandbox="allow-scripts allow-pointer-lock";
    frame.referrerPolicy="no-referrer";
    frame.allow="camera 'none'; microphone 'none'; geolocation 'none'; payment 'none'; fullscreen 'none'";
    frame.src="/"+release.file;
    const entry={view:oogaView(pilot),held:pilot.player.weapon.parked?.held};
    document.exitPointerLock?.();
    pilot.setActive(false);
    active={pilot,handle,frame,entry,releaseSound:BL.sound.holdOutput(),timer:setTimeout(fail,30000),ready:false,leaving:false};
    status.textContent="Opening "+release.name+"…";
    status.hidden=false;
    try {
      routes.enter(release);
      dialog.append(frame);
      dialog.showModal();
    } catch { fail(); }
  }
  window.addEventListener("message",event=>{
    const v=active;
    if (!v || v.port || event.source!==v.frame.contentWindow || event.origin!=="null" ||
        event.data!=="ooga.land.1" || event.ports.length!==1) return;
    const port=v.port=event.ports[0];
    v.entry.width=innerWidth;
    v.entry.height=innerHeight;
    port.onmessage=({data:m})=>{
      if (active!==v) return;
      if (m?.op==="failed") { fail(); return; }
      if (m?.op==="return") { close(m.view); return; }
      if (v.ready || m?.op!=="applied" || !v.latest || m.sequence!==v.latest) return;
      clearTimeout(v.timer);
      v.ready=true;
      status.hidden=true;
      v.frame.focus();
    };
    v.stop=watchOoga(BL,v.handle,packet=>{
      v.latest=packet.sequence;
      port.postMessage({op:"look",packet,entry:packet.sequence===1 ? v.entry : null});
    },fail);
  });
  window.addEventListener("resize",()=>{
    active?.port?.postMessage({op:"resize",width:innerWidth,height:innerHeight});
  });
  const depart=()=>close(null,true);
  window.addEventListener("pagehide",depart);
  BL.landHost=Object.freeze({
    get away() { return !!active; }, close:depart, playable:routes.playable,
    replaces:id=>replaced.has(id),
    entries:pilot=>installed.map(row=>({
      id:row.id, label:row.name, repo:row.repository+(row.sourcePath || ""), kind:"Unofficial demo",
      about:row.description+" Bring your Ooga’s public look and camera view.",
      visit:()=>visit(pilot,row)
    }))
  });
}
