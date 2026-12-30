// A land supplies its world, canvas and draw loop. The SDK owns the visit protocol.
// A fresh sandbox receives one visitor and is destroyed on return.
function connectOogaLand({open, resize, start, changed, roomChanged, dispose}, host=window) {
  if (host.parent===host || host.origin!=="null") throw new Error("Open this land through ₿IFRÖST");
  const {port1:port,port2}=new MessageChannel();
  let rig, revision=0, pending=null, applying=false, closed=false, firstFrame;
  function close() {
    if (closed) return;
    closed=true;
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
  port.onmessage=async({data:m})=>{
    if (closed) return;
    try {
      if (m?.op==="leave") { leave(); return; }
      if (m?.op==="resize") { size(m); return; }
      if (m?.op==="room" || m?.op==="peer" || m?.op==="pose") {
        if (m.op==="room" && rig && roomChanged) roomChanged(Object.freeze({status:m.status,self:m.self,slot:m.slot,
          players:Object.freeze(m.players.map(player=>Object.freeze(player)))}));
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
  return {leave};
}
