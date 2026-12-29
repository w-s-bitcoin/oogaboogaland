// The trusted chamber owns the choice and both requests. The game does not
// exist yet and never receives the verifier or the one-time code.
function askLandVisit(BL,visit,open,cancel) {
  const el=id=>document.getElementById(id);
  const box=el("land-consent"), mine=el("land-mine"), guest=el("land-guest"), note=el("land-notice");
  const {handle,release,pilot}=visit, {id,file,name,repository}=release;
  const destination={id,file,path:"/x/"+(release.slug || id)};
  const row=BL.characters.get(handle), account=BL.net?.state.me?.id;
  const controller=new AbortController(), {signal}=controller;
  const stillHere=()=>pilot.player.traits.name===handle && BL.net?.state.me?.id===account &&
    row && BL.characters.get(handle)===row && row.baked && !row.filtered && !row.withdrawn &&
    !BL.characters.visibility?.blocked(handle);
  function base64(bytes) {
    return btoa(String.fromCharCode(...bytes)).replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
  }
  async function post(op,data) {
    const response=await fetch("/_travel/"+op,{method:"POST",credentials:"omit",redirect:"error",
      headers:{"Content-Type":"application/json"},body:JSON.stringify({...destination,...data}),signal});
    if (!response.ok) throw new Error("Visit declined");
    return response.json();
  }
  el("land-title").textContent="Visit "+name+"?";
  el("land-operator").textContent="By "+repository.split("/")[0]+" · Local preview on "+location.host;
  note.textContent=stillHere() ? "Your Ooga · "+handle+" · No account or voice access" :
    "Your Ooga is unavailable. You can still play as a guest.";
  mine.disabled=!stillHere();
  guest.disabled=false;
  el("land-dismiss").addEventListener("click",cancel,{signal});
  el("land-cancel").addEventListener("click",cancel,{signal});
  box.addEventListener("cancel",e=>{e.preventDefault();cancel();},{signal});
  guest.addEventListener("click",()=>open({mode:"guest",id}),{signal});
  mine.addEventListener("click",async()=>{
    if (mine.disabled) return;
    mine.disabled=guest.disabled=true;
    note.textContent="Checking your visit…";
    const timer=setTimeout(cancel,12000);
    signal.addEventListener("abort",()=>clearTimeout(timer),{once:true});
    try {
      if (!stillHere()) throw new Error("Visitor changed");
      const revision=BL.lifehash.hash(JSON.stringify(row.baked));
      const verifier=base64(crypto.getRandomValues(new Uint8Array(32)));
      const challenge=base64(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(verifier))));
      const {code}=await post("request",{revision,challenge});
      if (!stillHere() || signal.aborted) throw new Error("Visit cancelled");
      const arrival=await post("exchange",{code,verifier});
      if (signal.aborted) return;
      if (!stillHere() || arrival.mode!=="local" || arrival.id!==id || arrival.handle!==handle ||
          arrival.revision!==revision || !arrival.subject) throw new Error("Visit declined");
      open(arrival);
    } catch {
      if (signal.aborted) return;
      note.textContent="We couldn’t confirm this Ooga. Play as a guest or return to ₿IFRÖST.";
      guest.disabled=false;
      guest.focus();
    } finally { clearTimeout(timer); }
  },{signal});
  box.showModal();
  return ()=>{ controller.abort(); box.close(); };
}
