// The OBL host owns the account. Only the active public fields cross the boundary.
// Notifications are complete look snapshots, with body bytes only on a body change.
function watchOoga(BL,handle,publish,withdraw) {
  let previous, last="", sequence=0, disposed=false;
  const account=BL.net?.state.me?.id;
  function stop() {
    if (disposed) return;
    disposed=true;
    stopEquipment();
    stopCharacter();
  }
  function changed() {
    if (disposed) return;
    const row=BL.characters.get(handle), body=row?.baked;
    if (!body || row.filtered || row.handle!==handle || BL.net?.state.me?.id!==account) {
      stop();
      withdraw();
      return;
    }
    // A signed-out offline pilot uses OBL's empty record. An account must wait for its equipment.
    if (account != null && !BL.equipment.state.loaded) return;
    const {selection,size,wardrobe,trip}=BL.equipment.state.record;
    const pet=BL.characterLive.pet(body);
    const active=pet?.item==="custom" ? pet.species || "original" : null;
    const appearance={
      equipment:{selection,size,wardrobe:BL.characterWardrobe.split(wardrobe,true)},
      pets:pet ? {format:1,active,sizes:active ? {[active]:pet.size} : {}} : null,
      movements:BL.characterLive.movements(body) || null,
      away:trip>0, outfit:null
    };
    const key=JSON.stringify(appearance);
    if (body===previous && key===last) return;
    const packet={sequence:++sequence,appearance};
    if (body!==previous) {
      packet.bytes=new TextEncoder().encode(JSON.stringify(body));
      packet.digest=row.digest;
    }
    previous=body;
    last=key;
    publish(packet);
  }
  const stopEquipment=BL.equipment.subscribe(changed);
  const stopCharacter=BL.characterLive.subscribe(name=>{ if (name===handle) changed(); });
  changed();
  return stop;
}

// Only the familiar pilot preferences may come back. Ownership, ammunition,
// permissions, world coordinates and the Ooga's identity stay with the host.
function oogaView(pilot) {
  const state=pilot.viewState(), pet=pilot.player?.pet;
  if (state && pet?.drive) state.control=pet.mount ? "ride" : "drive";
  return state;
}
function adoptOogaView(pilot,state) {
  if (!state || !["orbit","first-person","shoulder","birds-eye"].includes(state.view)
    || typeof state.combat!=="boolean" || ![1,-1].includes(state.side)
    || ![state.pitch,state.relYaw,state.distance,state.height].every(Number.isFinite)
    || Math.abs(state.pitch)>Math.PI/2 || Math.abs(state.relYaw)>1000 || Math.abs(state.height)>1000
    || state.distance<=0 || state.distance>=1000) return false;
  const {view,combat,side,pitch,relYaw,distance,height}=state;
  if (!pilot.adopt({view,combat,side,pitch,relYaw,distance,height},false)) return false;
  // Native adopt deliberately keeps a first-person destination's heading.
  // A new instance still needs the visitor's vertical look.
  if (view==="first-person") pilot.orbit.pitch=pilot.orbit.tPitch=pitch;
  if (state.control==="drive" || state.control==="ride") pilot.beginPet(state.control==="drive");
  return true;
}
