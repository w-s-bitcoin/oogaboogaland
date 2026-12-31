// The trusted chamber owns the choice and both requests. The game does not
// exist yet and never receives the verifier or the one-time code.
function landTravelClient(destination,prefix,credentials,controller) {
  function base64(bytes) {
    return btoa(String.fromCharCode(...bytes)).replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
  }
  async function post(op,data,signal=controller.signal) {
    const response=await fetch(prefix+op,{
      method:"POST",credentials,redirect:"error",
      headers:{"Content-Type":"application/json"},body:JSON.stringify({...destination,...data}),signal});
    if (!response.ok) throw Object.assign(new Error("Visit declined"),{status:response.status});
    return response.json();
  }
  async function grant(op,revision,signal) {
    const verifier=base64(crypto.getRandomValues(new Uint8Array(32)));
    const challenge=base64(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(verifier))));
    const {code}=await post(op,{revision,challenge},signal);
    return {code,verifier};
  }
  return {post,grant};
}

function askLandVisit(BL,visit,open,cancel) {
  const el=id=>document.getElementById(id);
  const box=el("land-consent"), mine=el("land-mine"), guest=el("land-guest"), note=el("land-notice");
  const {handle,release,pilot,accountOnly}=visit, {id,file,name,repository}=release;
  const destination={id,file,origin:release.origin,path:"/x/"+(release.slug || id)};
  const row=BL.characters.get(handle), account=BL.net?.state.me?.id;
  const controller=new AbortController(), {signal}=controller;
  const signIn=accountOnly && !account && BL.net.state.backend && BL.net.state.resolved;
  const previewSlot=!accountOnly && release.roomURL && location.pathname.startsWith("/second/") ? "/second" : "";
  const stillHere=()=>pilot.player.traits.name===handle && BL.net?.state.me?.id===account &&
    (!accountOnly || (account && BL.net.ownCharacter()?.handle===handle)) &&
    row && BL.characters.get(handle)===row && (accountOnly || row.baked || row.generated) && !row.filtered && !row.withdrawn &&
    !BL.characters.visibility?.blocked(handle);
  const {post,grant}=landTravelClient(destination,accountOnly ? "/api/land-travel/" : previewSlot+"/_travel/",
    accountOnly ? "same-origin" : "omit",controller);
  const shared=el("land-shared");
  el("land-links").hidden=!release.shell;
  const linkTest=el("land-check-link");
  linkTest.hidden=!release.shell || typeof demoVoiceLink!=="function";
  if (!linkTest.hidden) demoVoiceLink(linkTest,signal);
  el("land-duel-notice").textContent=(release.roomURL ? " The independent server at "+new URL(release.roomURL).host+
    " receives your public Ooga, a land-specific ID and your connection address." : "")+
    (release.duels ? " Duels at "+release.duels.name+" require both players to agree." : "")+
    (release.stream ? " Other players can livestream this public room on Ooga Chat. Nearby voice stays private." : "")+
    (release.voice ? " Nearby voice is optional. If you turn your mic on, the "+
      (release.roomURL ? "independent" : "OBL")+" room server receives your audio and relays it to nearby participants." : "");
  el("land-sharing").hidden=signIn || !release.rooms || !stillHere();
  shared.checked=false;
  el("land-title").textContent="Visit "+name+"?";
  el("land-operator").textContent="By "+repository.split("/")[0]+(accountOnly ? " · Hosted on " : " · Local preview on ")+new URL(release.origin).host;
  mine.textContent=signIn ? "Sign in with GitHub" : "Visit as my Ooga";
  note.textContent=signIn ? "Sign in to bring your Ooga, or play as a guest for free." :
    stillHere() ? "Your Ooga · "+handle+" · The game cannot access your account or mic" :
    "Your Ooga is unavailable. You can still play as a guest.";
  mine.disabled=!signIn && !stillHere();
  guest.disabled=false;
  el("land-dismiss").addEventListener("click",cancel,{signal});
  el("land-cancel").addEventListener("click",cancel,{signal});
  box.addEventListener("cancel",e=>{e.preventDefault();cancel();},{signal});
  // Ask the island before loading even a solo frame. A cached page may
  // describe a different set of permissions for the same release.
  async function approved() {
    mine.disabled=guest.disabled=shared.disabled=true;
    note.textContent="Checking the land…";
    try {
      const response=await fetch(landHealthPath(release),{credentials:"omit",redirect:"error",cache:"no-store",
        signal:AbortSignal.any([signal,AbortSignal.timeout(5000)])});
      if (response.status===204 && !signal.aborted) return true;
    } catch { /* Stay in the chamber. */ }
    if (!signal.aborted) note.textContent="This land changed or is offline. Return to ₿IFRÖST and reload before visiting.";
    return false;
  }
  guest.addEventListener("click",async()=>{
    if (!release.policy || await approved()) open({mode:"guest",id});
  },{signal});
  mine.addEventListener("click",async()=>{
    if (mine.disabled) return;
    if (signIn) {
      // Only the installed route can be a return target. Consent starts over.
      location.assign("/auth/login?next="+encodeURIComponent(destination.path));
      return;
    }
    if (release.policy && !await approved()) return;
    mine.disabled=guest.disabled=shared.disabled=true;
    note.textContent="Checking your visit…";
    const timer=setTimeout(cancel,12000);
    signal.addEventListener("abort",()=>clearTimeout(timer),{once:true});
    try {
      if (!stillHere()) throw new Error("Visitor changed");
      const revision=row.baked ? BL.lifehash.hash(JSON.stringify(row.baked)) : null;
      const {code,verifier}=await grant("request",revision,signal);
      if (!stillHere() || signal.aborted) throw new Error("Visit cancelled");
      const arrival=await post("exchange",{code,verifier});
      if (signal.aborted) return;
      if (!stillHere() || arrival.mode!==(accountOnly ? "account" : "local") || arrival.id!==id || arrival.handle!==handle ||
          arrival.revision!==revision || !arrival.subject) throw new Error("Visit declined");
      if (release.rooms && shared.checked) {
        visit.connectRoom=()=>joinLandRoom(BL,visit,(signal,challenge)=>{
          const current=BL.characters.get(handle);
          if (!current || current.filtered || current.withdrawn || BL.characters.visibility?.blocked(handle) ||
              accountOnly && (account!==BL.net.state.me?.id || BL.net.ownCharacter()?.handle!==handle))
            throw Object.assign(new Error("Visitor changed"),{status:403});
          const revision=current.baked ? BL.lifehash.hash(JSON.stringify(current.baked)) : null;
          return release.roomURL ? post("room-identity",{challenge,revision,audience:release.roomURL},signal) :
            grant("room-request",revision,signal);
        });
      }
      open(arrival);
    } catch {
      if (signal.aborted) return;
      note.textContent="We couldn’t confirm this Ooga. Play as a guest or return to ₿IFRÖST.";
      guest.disabled=false;
      guest.focus();
    } finally { clearTimeout(timer); }
  },{signal});
  box.showModal();
  return ()=>{ controller.abort(); shared.disabled=false; box.close(); };
}
