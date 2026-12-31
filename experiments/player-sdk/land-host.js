// OBL side. A route may select a reviewed slug. Only the host supplies the frame and visitor.
function landHealthPath({id,file,policy}) {
  return "/api/land-travel/health/"+id+"/"+file.slice(-69,-5)+(policy ? "/"+policy : "");
}

function installOogaLands(BL, releases, omitted=[], start="", ask=null, accountOnly=false, directory="/x/", island=false) {
  const replaced=new Set(omitted);
  const installed=releases.filter(release=>{
    if (accountOnly && (!release.origin || release.origin===location.origin)) return false;
    const site=BL.caveDirectory.registry.entries.find(row=>row.id===release.id);
    if (site && (site.status!=="open" || site.repository!==release.repository)) return false;
    replaced.add(release.id);
    return true;
  });
  const dialog=document.getElementById("land-visit"), back=document.getElementById("land-back");
  const status=document.getElementById("land-loading");
  const title=document.getElementById("crossing-title"), stage=document.getElementById("crossing-stage");
  const note=document.getElementById("land-appearance"), shelf={};
  const routes=landRoutes(BL,installed,start,leave,directory);
  let active=null;
  function explain(visit) {
    const {kind,version,reason}=visit.choice;
    const look=kind==="previous" ? "your last compatible look" : "your default Ooga";
    const line=kind==="current" ? "" : kind==="upgrade" ? "Your Ooga was updated for this land." :
      reason==="missing" ? "No custom look available. Showing "+look+"." :
      reason==="invalid" ? "Couldn’t load your latest look. Showing "+look+"." :
      "This land uses "+version+". Showing "+look+".";
    if (back.title===line) return;
    clearTimeout(visit.notice);
    back.title=note.textContent=line;
    note.hidden=!line;
    if (line) visit.notice=setTimeout(()=>{note.hidden=true;},7000);
  }
  function close(view,departing=false) {
    const visit=active;
    if (!visit) return;
    active=null;
    visit.health?.abort();
    clearTimeout(visit.timer);
    clearTimeout(visit.notice);
    back.title=note.textContent="";
    note.hidden=true;
    visit.disconnectRoom?.();
    visit.stop?.();
    visit.port?.close();
    visit.dismiss?.();
    visit.frame?.remove();
    visit.releaseSound?.();
    visit.shell?.dispose();
    if (visit.frame) dialog.close();
    visit.pilot.setActive(true);
    if (!adoptOogaView(visit.pilot,view)) adoptOogaView(visit.pilot,visit.view);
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
    active.disconnectRoom?.();
    active.disconnectRoom=null;
    active.timer=setTimeout(close,500);
    active.port.postMessage({op:"leave"});
  }
  back.onclick=leave;
  dialog.oncancel=e=>{ e.preventDefault(); leave(); };
  function visit(pilot,release) {
    if (active) return;
    const handle=pilot?.player?.traits.name;
    if (!pilot) return;
    // Suspending the pilot releases pet control. Snapshot it before the prompt.
    const v=active={pilot,handle,release,accountOnly,view:oogaView(pilot),ready:false,leaving:false};
    BL.gameplayCapture?.pause();
    document.exitPointerLock?.();
    pilot.setActive(false);
    try {
      // Enter history before asking. Back cancels even a still pending visit.
      routes.enter(release);
      if (ask) v.dismiss=ask(BL,v,arrival=>open(v,arrival),leave);
      else open(v,null);
    } catch { fail(); }
  }
  function open(v,arrival) {
    if (v!==active || v.frame) return;
    v.dismiss?.();
    v.dismiss=null;
    const {pilot,handle,release}=v, guest=arrival?.mode==="guest";
    const row=BL.characters.get(handle);
    if (!guest && (!handle || !row || row.filtered || row.withdrawn || BL.characters.visibility?.blocked(handle))) {
      shelf.previous?.clear();
      close();
      BL.hud.toast("Choose an available Ooga before visiting this land.");
      return;
    }
    const frame=document.createElement("iframe");
    frame.title=release.name;
    frame.sandbox="allow-scripts allow-pointer-lock";
    frame.referrerPolicy="no-referrer";
    // Delegate playback to the selected frame only after the visitor approves entry.
    frame.allow=(ask ? "autoplay; " : "")+"camera 'none'; microphone 'none'; geolocation 'none'; payment 'none'; fullscreen 'none'";
    if (release.origin) frame.credentialless=true;
    frame.src=(release.origin || "")+"/"+release.file;
    const entry=v.entry={view:v.view};
    if (accountOnly && !guest) v.account=BL.net.state.me?.id;
    if (arrival) entry.arrival=arrival;
    if (guest) {
      if (v.view) {
        entry.view={...v.view};
        delete entry.view.control;
      }
    } else entry.held=pilot.player.weapon.parked?.held;
    v.frame=frame;
    // Ordinary visits disconnect. The hosted pilot keeps only OBL links in the
    // parent. Its room voice always has a separate receive-only join.
    const audio=BL.voice?.stats;
    if (!release.shell && audio && (audio.enabled || audio.joining || audio.micWanted || audio.preflight || audio.preflightPending))
      BL.voice.stop();
    v.releaseSound=BL.sound.holdOutput();
    v.timer=setTimeout(fail,30000);
    title.textContent=release.name;
    title.toggleAttribute("data-long",release.name.length>14);
    stage.textContent="Preparing the land…";
    status.hidden=false;
    try {
      dialog.append(frame);
      if (release.shell) {
        v.shell=landShell(BL,v,leave);
        dialog.show();
      } else dialog.showModal();
    } catch { fail(); }
  }
  window.addEventListener("message",event=>{
    const v=active;
    if (!v?.frame || v.port || event.source!==v.frame.contentWindow || event.origin!=="null" ||
        event.data!=="ooga.land.1" || event.ports.length!==1) return;
    const port=v.port=event.ports[0];
    v.shell?.mix();
    stage.textContent="Getting your Ooga ready…";
    v.entry.width=innerWidth;
    v.entry.height=innerHeight;
    port.onmessage=({data:m})=>{
      if (active!==v) return;
      if (m?.op==="failed") { fail(); return; }
      if (m?.op==="return") { close(m.view); return; }
      if (m?.op==="pose") { v.sendPose?.(m.data); return; }
      if (m?.op==="action") { v.sendAction?.(m.self,m.data); return; }
      if (m?.op==="duel-attack") { v.attack?.(m.id,m.input); return; }
      if (m?.op!=="applied" || !v.latest || m.sequence!==v.latest) return;
      explain(v);
      v.refreshLook?.();
      if (v.ready) return;
      clearTimeout(v.timer);
      v.ready=true;
      if (v.release.managed) {
        v.health=new AbortController();
        v.offline=()=>{
          if (v!==active) return;
          close();
          BL.hud.toast("That land is offline · you’re back in ₿IFRÖST.");
        };
        BL.deferred.watchLand(landHealthPath(v.release),v.health.signal,v.offline);
      }
      status.hidden=true;
      if (!v.shell || v.shell.canFocus()) v.frame.focus();
      if (!v.leaving && v.connectRoom) v.disconnectRoom=v.connectRoom();
    };
    const arrival=v.entry.arrival;
    if (arrival?.mode==="guest") {
      // No equipment or publication subscriptions, even after live look changes.
      stage.textContent="Drawing the first view…";
      v.latest=1;
      v.choice={kind:"current"};
      port.postMessage({op:"look",entry:v.entry,packet:{sequence:1,bytes:null,
        defaultOoga:{handle:"Guest",github:"guest"},appearance:{}}});
      return;
    }
    // The user can sign out while a large game file is still loading.
    if (accountOnly && (arrival?.mode!=="account" || !v.account ||
        BL.net.state.me?.id!==v.account || BL.net.ownCharacter()?.handle!==v.handle)) { fail(); return; }
    v.stop=watchOoga(BL,v.handle,(packet,choice)=>{
      if (arrival && !v.latest && (packet.digest ?? null)!==arrival.revision) { fail(); return; }
      v.latest=packet.sequence;
      v.publicLook=packet.appearance;
      if (packet.bytes!==undefined) v.publicDigest=packet.digest ?? null;
      v.choice=choice;
      if (!v.ready) stage.textContent="Drawing the first view…";
      port.postMessage({op:"look",packet,entry:packet.sequence===1 ? v.entry : null});
    },()=>{
      close();
      BL.hud.toast("This Ooga is no longer available. You’re back in ₿IFRÖST.");
    },v.release,shelf);
    if (active!==v) v.stop();
  });
  window.addEventListener("resize",()=>{
    active?.port?.postMessage({op:"resize",width:innerWidth,height:innerHeight});
  });
  const depart=()=>{ close(null,true); shelf.previous?.clear(); };
  window.addEventListener("pagehide",depart);
  BL.landHost=Object.freeze({
    standalone:accountOnly && !island,
    get shell() { return active?.shell; },
    get broadcast() { return active?.broadcast; },
    get away() { return !!active; }, close:depart, playable:routes.playable,
    replaces:id=>replaced.has(id),
    entries:pilot=>installed.map(row=>({
      id:row.id, label:row.name, repo:row.repository+(row.sourcePath || ""), kind:"Unofficial demo",
      about:row.description+" Bring your Ooga’s public look and camera view.",
      visit:()=>visit(pilot,row)
    }))
  });
}
