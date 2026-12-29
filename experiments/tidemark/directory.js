// Local OBL host. Only two built-in, sandboxed demos can request a channel.
// The other sites in the native Map retain their ordinary link behavior.
(() => {
  "use strict";
  const BL=window.BL, $=id=>document.getElementById("local-"+id);
  const json=id=>JSON.parse(new TextDecoder().decode(Uint8Array.from(atob($(id).textContent),c=>c.charCodeAt(0))));
  const data=json("body"), profile=json("profile"), handle=data.character.handle;
  const scene=BL.scenes.bifrost, catalog=BL.equipmentWardrobe, hats=BL.equipmentHats;
  const pilot=()=>scene.debug?.pilot;
  const digest=BL.lifehash.hash(JSON.stringify(data));
  const live=BL.characterBaked.entry(data,digest);
  if (!BL.characters.get(handle)) throw new Error("Select a bundled OBL visitor for this fixture");
  BL.characterLive.hosted(live,data,digest);

  // Stand in for already verified publications and account notifications.
  // The game and the handoff subscribe to the very same selections.
  const outfits=profile.outfits || [], book=profile.pets;
  let pet=book ? catalog.repositoryPet(book) : undefined, motion=profile.movements, revision=0;
  const publishedPet=BL.characterLive.pet, publishedMotion=BL.characterLive.movements;
  BL.characterLive.pet=body=>body===data ? pet : publishedPet(body);
  BL.characterLive.movements=body=>body===data ? motion : publishedMotion(body);
  function options(id,rows) {
    $(id).replaceChildren(...rows.map(([value,label])=>new Option(label,value)));
  }
  options("outfit",[[-1,"Published look"],...outfits.map((o,i)=>[i,o.name])]);
  options("hat",[["","Original"],["none","No hat"],...hats.items.map(h=>[h.id,h.label])]);
  options("pet",[["original","Original"],...Object.entries(catalog.PET_SPECIES),["none","No pet"]]);
  $("pet").value=pet?.item==="none" ? "none" : pet?.species || "original";
  options("motion",[["own",motion ? "Personal" : "Standard"],["demo","Sway (demo)"]]);
  const clip=[0,1,0,-1].map(x=>[6*x,7,-6*x,4,4*x,3,2,2,8*x,1,4,7,5,-4,5,3]);
  const sway={format:2,idleSeconds:4,idle:clip,walk:clip,run:clip};
  function equip(selection,size,wardrobe) {
    BL.previewEquipment({selection,size,wardrobe,revision:++revision,declined:null,update:null});
  }
  equip(null,100,null);
  $("outfit").onchange=()=>{
    const choice=outfits[Number($("outfit").value)];
    $("hat").value=choice?.selection?.item || "";
    equip(choice?.selection || null,choice?.size || 100,choice?.wardrobe || null);
  };
  $("hat").onchange=()=>{
    const item=$("hat").value;
    equip(item ? {item,version:item==="none" ? null : hats.current(item)} : null,100,BL.equipment.state.record.wardrobe);
  };
  $("pet").onchange=()=>{
    const id=$("pet").value;
    pet=catalog.repositoryPet({format:1,active:id==="none" ? null : id,sizes:id==="none" ? {} : {[id]:book?.sizes[id] || 100}});
    BL.characterLive.notify(handle);
  };
  $("motion").onchange=()=>{
    motion=$("motion").value==="demo" ? sway : profile.movements;
    BL.characterLive.notify(handle);
  };

  // All directory entries use the Map's one live description and its native actions.
  // Return it to the panel before rebuilding the list or showing a pin or player.
  const rows=":scope > section > h3, :scope > section > button";
  function resetSpace(list) {
    for (const item of list.querySelectorAll(rows)) item.style.removeProperty("--room");
    list.style.removeProperty("--after");
  }
  // With no more scroll room above, share the difference across the preceding
  // gaps. Keeping it all at the top would leave a growing hole below the tabs.
  function spaceAbove(list,anchor,height) {
    const items=list.querySelectorAll(rows);
    const count=Array.prototype.indexOf.call(items,anchor);
    for (let i=0;i<count;i++) {
      // Scrolling on a high-density display can leave a fractional pixel.
      const gap=i===count-1 ? height : Math.round(height/(count-i));
      items[i].style.setProperty("--room",gap+"px");
      height-=gap;
    }
  }
  BL.prepareDirectory=(list,card,layers,enabled)=>{
    layers.before(card);
    card.removeAttribute("aria-labelledby");
    resetSpace(list);
    list.toggleAttribute("data-directory",enabled);
    if (!enabled) return;
    list.parentElement.scrollTop=0;
    let index=0;
    for (const row of list.querySelectorAll("[data-place],[data-land]")) {
      row.id="directory-row-"+index++;
      row.setAttribute("aria-expanded","false");
    }
  };
  BL.previewCard=(list,card,layers,show)=>{
    const panel=list.parentElement;
    const previous=list.querySelector('[aria-expanded="true"]');
    const row=list.querySelector('button[aria-pressed="true"]');
    const anchor=row || previous;
    // Measure before show() changes the old card's height or hides it.
    const top=anchor?.getBoundingClientRect().top;
    if (previous) {
      previous.setAttribute("aria-expanded","false");
      previous.removeAttribute("aria-controls");
    }
    resetSpace(list);
    if (row) {
      row.setAttribute("aria-expanded","true");
      row.setAttribute("aria-controls",card.id);
      card.setAttribute("aria-labelledby",row.id);
      row.after(card);
    } else {
      card.removeAttribute("aria-labelledby");
      layers.before(card);
    }
    show();
    if (!anchor || list.hidden || (!row && !card.hidden)) return;

    // A map pin may select a destination outside the visible list. Only that
    // case needs to bring a new row into view.
    const area=panel.getBoundingClientRect();
    if (row && (top+row.offsetHeight<=panel.firstElementChild.getBoundingClientRect().bottom || top>=area.bottom)) {
      row.scrollIntoView({block:"center"});
      return;
    }
    // Scrolling alone clamps at either end. Supply only the missing space,
    // measured afresh each time, so even a switch down the list at scrollTop 0
    // leaves the chosen button under the pointer. Never scroll to the card.
    const delta=anchor.getBoundingClientRect().top-top;
    const target=panel.scrollTop+delta;
    const limit=panel.scrollHeight-panel.clientHeight;
    if (target<0) spaceAbove(list,anchor,-target);
    if (target>0 && target>=limit) {
      // A short list stretches to fill the panel before it starts scrolling.
      const slack=list.getBoundingClientRect().bottom-list.lastElementChild.getBoundingClientRect().bottom;
      list.style.setProperty("--after",target-limit+Math.max(0,slack)+1+"px");
    }
    panel.scrollTop=Math.max(0,target);
  };

  const lands=[
    {id:"tidemark",label:"Tidemark",about:"Ring the garden bell with your Ooga."},
    {id:"breakwater",label:"Breakwater",about:"Explore the coast at sunset."}
  ];
  let frame, port, waiting, stop, timeout, latest=0, ready=false;
  const landList=scene.navigationLands;
  scene.navigationLands=()=>{
    const sections=landList();
    const group=sections.find(g=>g.title==="Independent sites") || {title:"Independent lands",entries:[]};
    group.entries=group.entries.filter(row=>row.id!=="entropylab");
    if (!group.entries.length) group.title="Independent lands";
    if (!sections.includes(group)) sections.push(group);
    for (const land of lands) group.entries.push({...land,kind:"Local preview",href:"./bifrost.html",
      preview:()=>visit(land)});
    return sections;
  };
  function tools(open) {
    $("tools").hidden=!open;
    $("gear").setAttribute("aria-expanded",open);
    if (open) {
      document.exitPointerLock?.();
      if (!BL.previewAway) $("report").textContent="Choose a look here, then visit either land from the Directory.";
      else if (ready) port.postMessage({op:"check"});
    } else if (BL.previewAway) frame?.focus();
    else document.getElementById("scene").focus();
  }
  $("gear").onclick=()=>tools($("tools").hidden);
  $("done").onclick=()=>tools(false);
  $("map").onclick=()=>{
    tools(false);
    BL.destinationMap.open();
    // Include the settings below the last two rows, leaving space to expand.
    const panel=document.querySelector("#minimap-places[data-directory]")?.parentElement;
    if (panel) panel.scrollTop=panel.scrollHeight;
  };
  function resume(view) {
    clearTimeout(timeout);
    BL.previewAway=false;
    $("travel").classList.remove("visiting");
    $("frame").hidden=true;
    $("map").hidden=false;
    pilot()?.setActive(true);
    if (pilot() && view) adoptOogaView(pilot(),view);
    tools(false);
  }
  function release() {
    stop?.(); stop=null; port?.close(); port=null; frame?.remove(); frame=null;
    latest=0; ready=false;
    clearTimeout(timeout);
  }
  function fail() {
    release(); resume();
    tools(true);
    $("report").textContent="The preview could not open. Your Ooga is still here.";
  }
  function visit(land) {
    const p=pilot();
    if (!p?.player || p.player.traits.name!==handle || BL.previewAway) return;
    waiting={op:"enter",land:land.id,view:oogaView(p),width:innerWidth,height:innerHeight};
    // The unarmed chamber has parked the selected weapon. On the first
    // crossing only, pick that slot if the demo already has it.
    if (!frame) waiting.held=p.player.weapon.parked?.held;
    tools(false);
    p.controls.reset();
    p.setActive(false);
    BL.previewAway=true;
    $("travel").classList.add("visiting");
    $("map").hidden=true;
    $("frame").hidden=false;
    timeout=setTimeout(fail,30000);
    if (ready) { port.postMessage(waiting); frame.focus(); return; }
    frame=document.createElement("iframe");
    frame.title="Independent lands";
    frame.sandbox="allow-scripts allow-pointer-lock";
    frame.referrerPolicy="no-referrer";
    frame.src="./visitor.html";
    $("frame").replaceChildren(frame);
  }
  window.addEventListener("message",event=>{
    if (!frame || port || event.source!==frame.contentWindow || event.origin!=="null" ||
        event.data!=="ooga.preview.1" || event.ports.length!==1) return;
    port=event.ports[0];
    waiting.width=innerWidth;
    waiting.height=innerHeight;
    port.onmessage=({data:m})=>{
      if (m?.op==="failed") { fail(); return; }
      if (m?.op==="return" && BL.previewAway) { resume(m.view); return; }
      if (m?.op!=="applied" || m.sequence!==latest) return;
      clearTimeout(timeout);
      const place=m.coast ? "Breakwater" : "Tidemark";
      const view=m.first ? "First person" : "Third person";
      $("report").textContent=place+" · "+view+" · "+(m.fitted ? "Look applied" : "Some pieces do not fit")+" · revision "+latest;
      if (!ready) { ready=true; frame.focus(); }
    };
    stop=watchOoga(BL,handle,packet=>{
      latest=packet.sequence;
      $("report").textContent="Updating the land…";
      port.postMessage({op:"look",packet,entry:latest===1 ? waiting : null});
    },fail);
  });
  window.addEventListener("resize",()=>{
    if (BL.previewAway && port) port.postMessage({op:"resize",width:innerWidth,height:innerHeight});
  });
  function show() {
    if (!pilot()?.player) { requestAnimationFrame(show); return; }
    $("travel").hidden=false;
  }
  show();
  window.addEventListener("pagehide",()=>{
    if (BL.previewAway) resume();
    release();
  });
})();
