// A land supplies its world, canvas and draw loop. The SDK owns the visit protocol.
// A fresh sandbox receives one visitor and is destroyed on return.
function connectOogaLand({open, resize, start, changed, roomChanged, roomPulse, duelChanged, shellChanged, gameSound, dispose}, host=window) {
  if (host.parent===host || host.origin!=="null") throw new Error("Open this land through ₿IFRÖST");
  const {port1:port,port2}=new MessageChannel();
  const broadcast=oogaBroadcast(host,gameSound);
  let rig, revision=0, pending=null, applying=false, closed=false, firstFrame;
  let room=null, duel=null;
  function close() {
    if (closed) return;
    closed=true;
    broadcast.close();
    room=null;
    pending=null;
    if (firstFrame!==undefined) host.cancelAnimationFrame(firstFrame);
    port.close();
    host.removeEventListener("pagehide",close);
    // End holds and effects while the game's props and audio are still live.
    try { rig?.actions?.cancel(); }
    finally { try { dispose?.(); } finally { rig?.dispose(); } }
  }
  function leave() {
    if (closed) return;
    port.postMessage({op:"return",view:rig && oogaView(rig.pilot)});
    close();
  }
  function size(m) {
    if (![m.width,m.height].every(n=>Number.isInteger(n) && n>0 && n<=16384)) throw new Error("Invalid viewport");
    // An embedded document's layout viewport can be wider than the visible game.
    // Make fixed HUD controls and container queries follow the same pixels as the canvas.
    const root=host.document.getElementById("land-root");
    root.style.width=m.width+"px";
    root.style.height=m.height+"px";
    resize(m.width,m.height);
  }
  const sendPose=data=>port.postMessage({op:"pose",data});
  const attack=input=>port.postMessage({op:"duel-attack",id:duel.id,input});
  function match(snapshot) {
    duel=snapshot && Object.freeze(snapshot);
    rig.setDuel?.(duel?.phase==="active" ? attack : null);
    duelChanged?.(duel);
  }
  function roster({status,self,slot,flags=0,players}) {
    if (status!=="joined" || self!==room?.self) broadcast.close();
    if (duel && (status!=="joined" || self!==room?.self)) match(null);
    // A saved callback cannot send into a replacement seat or a later visit.
    const send=data=>{
      if (closed || !room || room.self!==self || room.status!=="joined" || !validLandAction(data)) return false;
      if (data.action==="activate" && (room.flags & (1<<data.key))) return false;
      port.postMessage({op:"action",self,data});
      return true;
    };
    room=Object.freeze({status,self,slot,flags,players:Object.freeze(players.map(player=>Object.freeze(player))),
      select(id) {
        if (room?.self===self && room.status==="joined" && id!==self && room.players.some(p=>p.id===id))
          port.postMessage({op:"select-player",id});
      },
      pulse:(key,value=100)=>send({action:"pulse",key,value}),
      activate:key=>send({action:"activate",key})});
    roomChanged?.(room);
  }
  port.onmessage=async({data:m,ports})=>{
    if (closed) return;
    try {
      if (m?.op==="leave") { leave(); return; }
      if (m?.op==="broadcast" && room?.status==="joined" && ports?.length===1) {
        broadcast.connect(ports[0]);
        return;
      }
      if (m?.op==="shell") {
        if (Number.isFinite(m.volume) && m.volume>=0 && m.volume<=1 && Number.isSafeInteger(m.width) && m.width>=0)
          shellChanged?.({volume:m.volume,width:m.width});
        return;
      }
      if (m?.op==="resize") { size(m); return; }
      if (m?.op==="duel" && rig && room?.status==="joined") {
        match(m.state);
        return;
      }
      if (m?.op==="pulse") {
        const player=room?.players.find(p=>p.id===m.id);
        if (player && player.id!==room.self && room.status==="joined")
          roomPulse?.({player,key:m.key,value:m.value});
        return;
      }
      if (m?.op==="room" || m?.op==="peer" || m?.op==="pose") {
        if (m.op==="room" && rig) roster(m);
        rig?.receiveRoom?.(m,sendPose);
        return;
      }
      if (m?.op!=="look") return;
      const packet=m.packet;
      if (!Number.isSafeInteger(packet.sequence) || packet.sequence<=revision) return;
      revision=packet.sequence;
      // Bound the queue while a body is being verified. A later outfit-only
      // snapshot still needs the most recent pending body.
      if (packet.bytes===undefined && pending?.bytes!==undefined) {
        packet.bytes=pending.bytes;
        packet.digest=pending.digest;
        packet.defaultOoga=pending.defaultOoga;
      }
      pending=packet;
      if (applying) return;
      applying=true;
      while (pending && !closed) {
        const {bytes,digest,sequence,appearance,defaultOoga}=pending;
        pending=null;
        if (!rig) {
          const entry=m.entry;
          size(entry);
          rig=open(bytes,{appearance,expectedDigest:digest,defaultOoga,
            arrival:entry.arrival ? Object.freeze(entry.arrival) : null});
          if (entry.held===1 || entry.held===2) rig.crew.selectWeapon(entry.held,rig.cave);
          rig.step(0);
          adoptOogaView(rig.pilot,entry.view);
          start(rig);
          // Let the game draw once before the host removes its loading screen
          // and starts the visitor's fallback notice.
          if (closed) return;
          await new Promise(resolve=>{firstFrame=host.requestAnimationFrame(resolve);});
          firstFrame=undefined;
          if (closed) return;
        } else {
          const ok=bytes!==undefined ? await rig.revise(bytes,sequence,digest,appearance,defaultOoga) : rig.updateAppearance(appearance,sequence);
          if (closed) return;
          if (!ok) throw new Error("Invalid publication");
          rig.step(0);
          changed?.(rig);
        }
        port.postMessage({op:"applied",sequence});
      }
      applying=false;
    } catch {
      if (!closed) port.postMessage({op:"failed"});
      close();
    }
  };
  host.addEventListener("pagehide",close,{once:true});
  // The installer pins the exact parent before parsing builder markup.
  // A static offline build still lives beside its chamber.
  const chamber=host.document.getElementById("ooga-parent")?.content || host.location.origin;
  host.parent.postMessage("ooga.land.1",chamber,[port2]);
  return {leave,broadcastFrame:broadcast.frame};
}
