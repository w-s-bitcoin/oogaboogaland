// Trusted controls stay outside the land. Only the room can start or end
// a match. A frame may submit an attack for its own current match only.
function landDuelPanel(visit,peers,send) {
  const panel=document.getElementById("land-duels");
  const status=document.getElementById("land-duel-status");
  const actions=document.getElementById("land-duel-actions");
  const arena=visit.release.duels.name;
  let current=null, timer, choosing=false, next=0, self, challenged=null, accepted=null;
  function button(text,action) {
    const node=document.createElement("button");
    node.type="button";
    node.className="menu-button";
    node.textContent=text;
    node.onclick=action;
    actions.append(node);
  }
  function clear() {
    clearInterval(timer);
    status.replaceChildren();
    actions.replaceChildren();
    panel.hidden=false;
    choosing=false;
  }
  function idle() {
    clear();
    current=challenged=accepted=null;
    panel.hidden=!peers.size || !!visit.selectPlayer;
    if (!panel.hidden) button("Duel",choose);
  }
  function challenge(id) {
    if (current || !peers.has(id)) return;
    challenged=id;
    send({duel:"challenge",id});
    visit.frame.focus();
  }
  function choose() {
    clear();
    choosing=true;
    status.textContent=arena;
    for (const [id,peer] of peers) {
      button("Challenge "+peer.handle,()=>challenge(id));
    }
    button("Cancel",close);
  }
  function close() {
    idle();
    visit.frame.focus();
  }
  function health(name,value) {
    const line=document.createElement("div"), bar=document.createElement("meter");
    bar.min=0; bar.max=100; bar.low=25; bar.high=50; bar.optimum=100; bar.value=value;
    bar.setAttribute("aria-label",name==="You" ? "Your health" : name+" health");
    line.append(name,bar,value+" HP");
    status.append(line);
  }
  function show(msg) {
    const {phase,id,reason}=msg;
    const peer=peers.get(msg.peer);
    if (phase!=="refused" && (typeof id!=="string" || !/^[a-f0-9-]{36}$/.test(id))) return;
    if (phase==="offered" && (!peer || challenged!==msg.peer)) return;
    if (phase==="active" && (!peer || current?.id!==id || current.peer!==msg.peer ||
        (challenged!==msg.peer && accepted!==id) || !landByte(msg.hp,100) || !landByte(msg.opponentHP,100) ||
        !landByte(msg.wait,3000) || !landByte(msg.remaining,183000))) return;
    if (phase==="ended" && id!==current?.id) return;
    if (phase==="refused" && current?.id && current.phase!=="ended") return;
    if (phase==="invited" && !peer) { send({duel:"decline",id}); return; }
    const ongoing=phase==="active" && current?.phase==="active" && id===current.id;
    if (ongoing) { clearInterval(timer); status.replaceChildren(); }
    else { clear(); visit.hidePlayer?.(); }
    current=msg;
    const command=duel=>()=>{
      if (duel==="accept") accepted=id;
      else challenged=accepted=null;
      send({duel,id});
      visit.frame.focus();
    };
    if (phase==="refused" || phase==="ended") {
      const win=msg.winner===self, result=win ? "Victory" : "Defeat";
      const reasons={defeat:"Knockout",draw:"Time’s up · Draw",left:"Opponent left",fled:win ? "Opponent left the arena" : "You left the arena",
        forfeit:win ? "Opponent yielded" : "You yielded",declined:"Challenge declined",cancelled:"Challenge cancelled",expired:"Challenge expired",
        busy:"Player unavailable",arena:"Meet on "+arena+" to duel"};
      status.textContent=(msg.winner ? result+" · " : "")+reasons[reason];
      button("Done",close);
    } else if (phase==="active") {
      const label=document.createElement("strong");
      label.setAttribute("aria-live","off");
      status.append(label);
      health("You",msg.hp);
      health(peer.handle,msg.opponentHP);
      if (!ongoing) {
        button("Yield",command("yield"));
        visit.frame.focus();
      }
      const now=performance.now(), start=now+msg.wait, end=now+msg.remaining;
      function tick() {
        const t=performance.now(), left=Math.ceil((start-t)/1000), seconds=Math.max(0,Math.ceil((end-t)/1000));
        const time=Math.floor(seconds/60)+":"+String(seconds%60).padStart(2,"0");
        const title=msg.outside ? "Return to "+arena+" · "+time :
          left>0 ? "Fight in "+left : arena+" · "+time;
        if (title!==label.textContent) label.textContent=title;
        if (!seconds) clearInterval(timer);
      }
      timer=setInterval(tick,250);
      tick();
    } else if (phase==="invited") {
      status.textContent=peer.handle+" challenged you on "+arena;
      button("Accept",command("accept"));
      button("Decline",command("decline"));
    } else {
      status.textContent="Waiting for "+peer.handle;
      button("Cancel",command("cancel"));
    }
    if (phase==="active") msg.arena=visit.release.duels;
    if (phase!=="refused") visit.port.postMessage({op:"duel",state:msg});
  }
  return {
    challenge,
    roster() {
      visit.attack=(id,input)=>{
        const now=performance.now();
        if (current?.phase!=="active" || current.id!==id || now<next || !validLandAttack(input)) return;
        next=now+55;
        send({duel:"attack",id,input});
      };
      if (!current) choosing && peers.size ? choose() : idle();
    },
    receive(msg,seat) {
      const {phase,id,peer,reason,winner,hp,opponentHP,wait,remaining,outside}=msg;
      if (!["active","invited","offered","ended","refused"].includes(phase) ||
          (reason!==undefined && typeof reason!=="string")) return;
      self=seat;
      show({phase,id,peer,reason,winner,hp,opponentHP,wait,remaining,outside});
    },
    reset() {
      clear();
      current=challenged=accepted=visit.attack=null;
      panel.hidden=true;
    }
  };
}
