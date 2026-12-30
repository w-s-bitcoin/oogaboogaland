// The loopback preview has two fixture accounts. Only the verified roster
// supplies a name or target. Selecting a body never grants consent to duel.
function starterPlayerPanel(visit) {
  const el=id=>document.getElementById(id);
  const other=el("other"), card=el("player-card"), challenge=el("challenge");
  const mute=el("mute"), volume=el("volume"), profile=el("profile"), info=el("player-info");
  let target, voice, duels, muted=false;
  function show(open) {
    card.hidden=!open;
    other.setAttribute("aria-expanded",String(open));
    info.hidden=true;
    profile.setAttribute("aria-expanded","false");
    challenge.disabled=!el("land-duels").hidden;
  }
  function level() {
    mute.textContent=muted ? "Unmute" : "Mute";
    mute.setAttribute("aria-pressed",String(muted));
    voice.setLevel(target,muted ? 0 : volume.valueAsNumber/100);
  }
  mute.onclick=()=>{ muted=!muted; level(); };
  volume.oninput=()=>{ muted=false; level(); };
  profile.onclick=()=>{
    info.hidden=!info.hidden;
    profile.setAttribute("aria-expanded",String(!info.hidden));
  };
  challenge.onclick=()=>{
    show(false);
    duels.challenge(target);
  };
  other.onclick=()=>{ show(card.hidden); if (card.hidden) visit.frame.focus(); };
  other.parentElement.onkeydown=e=>{
    if (e.key==="Escape") { show(false); visit.frame.focus(); }
  };
  visit.hidePlayer=()=>show(false);
  visit.selectPlayer=id=>{ if (target && target===id) show(true); };
  visit.rosterChanged=(peers,audio,matches)=>{
    const id=peers?.keys().next().value;
    if (id===target) return;
    target=id;
    voice=audio;
    duels=matches;
    show(false);
    other.hidden=!id;
    if (!id) return;
    other.textContent=peers.get(id).handle;
    other.setAttribute("aria-label",other.textContent);
    info.textContent=other.textContent+" · Local test account";
    challenge.hidden=!duels;
    mute.hidden=volume.parentElement.hidden=!voice;
    muted=false;
    volume.value=100;
    if (voice) level();
  };
}
