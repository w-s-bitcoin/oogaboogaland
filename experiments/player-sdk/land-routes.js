// The address names an installed release. The chamber owns the document,
// history state, Map and pilot throughout the visit.
function landRoutes(BL,installed,start,leave,directory="/x/") {
  const path=row=>directory+(row.slug || row.id);
  const byPath=new Map(installed.map(row=>[path(row),row]));
  const full=document.getElementById("minimap-full");
  const state={scene:"bifrost",place:null};
  let ready=false, visiting=false, navigating=false, chamberTitle, chamberURL;
  function chamber() {
    document.title=chamberTitle;
    history.replaceState(state,"",chamberURL);
  }
  function show() {
    const address=location.pathname;
    if (address!==directory && full.open) BL.destinationMap.close(true);
    if (address===directory) {
      if (!full.open && !BL.destinationMap.open()) { chamber(); return; }
      document.title="Independent lands · "+chamberTitle;
      const first=installed[0];
      const row=first && document.querySelector('#minimap-places [data-land="'+first.id+'"]');
      if (row) {
        row.closest("section").scrollIntoView({block:"nearest"});
        row.focus({preventScroll:true});
      }
      return;
    }
    const release=byPath.get(address);
    if (!release) return;
    // Go through the same action as the Map so the live chamber chooses the Ooga.
    for (const group of BL.destinationMap.lands()) {
      const entry=group.entries.find(row=>row.id===release.id && row.visit);
      if (entry) { entry.visit(); break; }
    }
    if (!visiting) chamber();
  }
  function remember() {
    ready=true;
    chamberTitle=document.title;
    chamberURL=location.pathname+location.search;
  }
  function playable() {
    remember();
    if (!start.startsWith(directory)) return;
    const address=byPath.has(start) ? start : directory;
    const missing=address!==start;
    start="";
    history.replaceState(state,"",address);
    show();
    if (missing) BL.hud.toast("This land is unavailable. Choose another in ₿IFRÖST.");
  }
  function enter(row) {
    // A walk from the hub reaches the chamber after the first playable
    // frame. Keep that entry's return address too.
    if (!location.pathname.startsWith(directory)) remember();
    visiting=true;
    if (location.pathname!==path(row))
      history.pushState({...state,fromChamber:true},"",path(row));
    document.title=row.name+" · "+chamberTitle;
  }
  function closed(departing) {
    visiting=false;
    if (departing) { navigating=false; return; }
    document.title=chamberTitle;
    if (navigating) {
      navigating=false;
      show();
    } else if (history.state?.fromChamber) history.back();
    else chamber();
  }
  // Traversal already moved the address. Wait for the outgoing view before
  // reopening the directory or starting the next visit. Never pop twice.
  window.addEventListener("popstate",()=>{
    if (!ready) return;
    if (visiting) {
      if (!navigating) { navigating=true; leave(); }
    } else if (location.pathname.startsWith(directory)) show();
  });
  window.addEventListener("pageshow",event=>{
    if (event.persisted && ready && !visiting && location.pathname.startsWith(directory)) show();
  });
  full.addEventListener("close",()=>{
    if (!full.open && location.pathname===directory) chamber();
  });
  return {playable,enter,closed};
}
