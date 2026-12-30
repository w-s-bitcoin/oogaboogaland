// A hosted visit occupies the viewport below OBL's rail and panel windows.
// Keep the existing presence socket. "none" is a real OBL zone with no local
// audience. The Room still resolves mutual voice links and revocations there.
function landShell(BL,visit,leave) {
  const el=id=>document.getElementById(id);
  const rail=el("rail"), back=el("land-back"), nearby=el("land-nearby");
  const box=el("land-voice"), title=el("land-nearby-title"), dialog=el("land-visit");
  const scene=el("scene"), menu=el("game-menu"), name=visit.release.name;
  const prior={zone:BL.net.state.zone,inert:scene.inert};
  const events=new AbortController(), {signal}=events;
  // Only the final game level and the space left for the land's HUD cross
  // the frame boundary. A visit cannot read or change the OBL mixer.
  let lastVolume=-1, lastWidth=-1;
  function mix() {
    if (!visit.port || visit.leaving) return;
    const volume=BL.sound.muted ? 0 : BL.sound.master;
    const width=Math.max(0,Math.floor(rail.getBoundingClientRect().left));
    if (volume===lastVolume && width===lastWidth) return;
    lastVolume=volume;
    lastWidth=width;
    visit.port.postMessage({op:"shell",volume,width});
  }
  const unmute=BL.sound.subscribe(mix), unmix=BL.sound.watch(mix);
  const size=new ResizeObserver(mix);
  size.observe(rail);
  window.addEventListener("resize",mix,{signal});
  const canFocus=()=>menu.hidden && !document.querySelector("dialog:modal") &&
    !document.activeElement?.closest(".sheet, #rail, #land-voice, #land-duels");
  function show(open) {
    box.toggleAttribute("data-visible",open);
    nearby.setAttribute("aria-expanded",String(open));
    if (open) box.querySelector("button:not([hidden])")?.focus({preventScroll:true});
  }
  function sync() {
    nearby.hidden=box.hidden;
    nearby.toggleAttribute("data-listening",box.hasAttribute("data-open"));
    nearby.toggleAttribute("data-speaking",el("land-mic").getAttribute("aria-pressed")==="true");
    if (box.hidden) show(false);
  }
  const observe=new MutationObserver(sync);
  observe.observe(box,{attributes:true,subtree:true,attributeFilter:["hidden","data-open","aria-pressed"]});
  nearby.addEventListener("click",()=>show(!box.hasAttribute("data-visible")),{signal});
  document.addEventListener("pointerdown",e=>{
    if (!nearby.contains(e.target) && !box.contains(e.target)) show(false);
  },{capture:true,signal});
  window.addEventListener("blur",()=>{
    if (document.activeElement===visit.frame) {
      show(false);
      if (!menu.hidden) el("game-menu-close").click();
    }
  },{signal});
  window.addEventListener("keydown",event=>{
    if (event.key!=="Escape" || !box.hasAttribute("data-visible") || document.querySelector("dialog:modal")) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    show(false);
    visit.frame.focus();
  },{capture:true,signal});
  back.textContent="←";
  back.classList.add("rail-button");
  title.hidden=false;
  title.textContent="Nearby in "+name;
  rail.prepend(back,nearby);
  // A panel can be above the viewport. Anchor voice in the same document
  // layer as Menu so it can open without closing or moving the panel.
  document.body.append(box);
  document.body.dataset.landShell=visit.release.id;
  scene.inert=true;
  BL.net.setZone("none");
  sync();
  return {
    name, canFocus, mix,
    wayOut:{ label:"Return to ₿IFRÖST",take:leave },
    menuItems:()=>box.hidden ? [] : [{label:"Nearby voice",take:()=>show(true)}],
    dispose() {
      events.abort();
      observe.disconnect();
      size.disconnect();
      unmute();
      unmix();
      show(false);
      if (!menu.hidden) el("game-menu-close").click();
      nearby.hidden=title.hidden=true;
      back.classList.remove("rail-button");
      back.textContent="← ₿IFRÖST";
      dialog.append(box,back,nearby);
      delete document.body.dataset.landShell;
      scene.inert=prior.inert;
      if (BL.net.state.zone==="none") BL.net.setZone(prior.zone);
    }
  };
}
