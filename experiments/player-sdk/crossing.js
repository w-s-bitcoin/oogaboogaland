// The OBL host owns the account. Only the active public fields cross the boundary.
// Notifications are complete look snapshots, with body bytes only on a body change.
function watchOoga(BL,handle,publish,withdraw,land={},shelf={}) {
  let previous, last="", sequence=0, disposed=false, observed, digest, choice;
  const account=BL.net?.state.me?.id;
  const initial=BL.characters.get(handle);
  const owner=(initial?.github || handle).toLowerCase();
  // Re-entry may reuse the last good body only while the host still has
  // the very same publication. No history crosses a sign-out or a reload.
  if (!initial?.baked || shelf.row?.deref()!==initial || shelf.account!==account || shelf.owner!==owner)
    shelf.previous=new Map();
  shelf.account=account;
  shelf.owner=owner;
  function readRevision(body,expected) {
    if (!body) return null;
    if (body.body!==BL.characterBaked.BODY) return {body:body.body};
    try {
      if (BL.characterBaked.validate(body)) return {};
      const text=JSON.stringify(body);
      if (text.length>BL.characterBaked.LIMITS.bytes) return {};
      const hash=BL.lifehash.hash(text);
      if (expected!==undefined && hash!==expected) return {};
      const bytes=new TextEncoder().encode(text);
      if (bytes.length>BL.characterBaked.LIMITS.bytes) return {};
      const good={body:body.body,bytes,digest:hash};
      shelf.previous.set(body.body,good);
      return good;
    } catch { return {}; }
  }
  function stop() {
    if (disposed) return;
    disposed=true;
    stopEquipment();
    stopCharacter();
    stopAccount?.();
  }
  function changed() {
    if (disposed) return;
    const row=BL.characters.get(handle), body=row?.baked;
    const who=body?.character;
    if (!row || row.filtered || row.withdrawn || row.handle!==handle || BL.net?.state.me?.id!==account ||
        (row.github || handle).toLowerCase()!==owner || BL.characters.visibility?.blocked(handle) ||
        (who && (who.handle!==handle || String(who.github || who.handle).toLowerCase()!==owner)) ||
        (!body && observed)) {
      shelf.previous.clear();
      shelf.row=null;
      stop();
      withdraw();
      return;
    }
    // A signed-out offline pilot uses OBL's empty record. An account must wait for its equipment.
    if (account != null && BL.equipment.state.supported!==false && !BL.equipment.state.loaded) return;
    if (!choice || observed!==body || digest!==row.digest) {
      observed=body;
      digest=row.digest;
      const current=readRevision(body,digest);
      choice=characterVersions.resolve({current,previous:shelf.previous},land);
    }
    if (shelf.row?.deref()!==row) shelf.row=new WeakRef(row);
    const {selection,size,wardrobe,trip}=BL.equipment.state.record;
    // Pet and motion belong to the validated publication. A newer body must
    // neither replace them nor clear them on a retained compatible look.
    const revision=choice.revision;
    if (choice.kind==="current") {
      const pet=BL.characterLive.pet(body);
      const active=pet?.item==="custom" ? pet.species || "original" : null;
      revision.pets=pet ? {format:1,active,sizes:active ? {[active]:pet.size} : {}} : null;
      revision.movements=BL.characterLive.movements(body) || null;
    }
    const appearance={
      equipment:{selection,size,wardrobe:BL.characterWardrobe.split(wardrobe,true)},
      pets:revision?.pets || null, movements:revision?.movements || null,
      away:trip>0, outfit:null
    };
    const key=JSON.stringify(appearance);
    if (choice===previous && key===last) return;
    const packet={sequence:++sequence,appearance};
    if (!previous || choice.revision!==previous.revision) {
      if (choice.revision) {
        packet.bytes=choice.revision.bytes;
        packet.digest=choice.revision.digest;
      } else {
        // Explicit null selects the native default. Missing bytes alone
        // mean an equipment update and must never change the body.
        packet.bytes=null;
        packet.defaultOoga={handle,github:owner};
      }
    }
    previous=choice;
    last=key;
    publish(packet,choice);
  }
  const stopEquipment=BL.equipment.subscribe(changed);
  const stopCharacter=BL.characterLive.subscribe(name=>{ if (name===handle) changed(); });
  const stopAccount=account != null ? BL.net.subscribe(()=>{
    if (BL.net.state.me?.id!==account) changed();
  }) : null;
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
