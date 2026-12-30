// Connect an existing Three.js game. Its world, collision and rendering stay local.
// Use visit.step(dt) in the game's loop, or supply frame() to run one SDK-owned loop.
function attachOogaGame(THREE, {
  scene, camera, renderer, canvas=renderer.domElement, resize, ready, changed, dispose,
  frame, paused, action, ability, roomChanged, roomPulse, duelChanged, gameplayPublic, gameSound, ...options
}, host=window) {
  if (!(scene instanceof THREE.Scene) || !(camera instanceof THREE.PerspectiveCamera))
    throw new Error("Use the supplied THREE instance for the scene and perspective camera");
  const sdk=createOogaSDK(THREE,host);
  const doc=host.document, el=id=>doc.getElementById(id);
  const root=el("land-root"), bar=el("ooga-actions"), view=el("ooga-view");
  const listeners=new AbortController(), signal=listeners.signal;
  const position=new THREE.Vector3(), velocity=new THREE.Vector3();
  let player, width, height, last, raf, arrival=null, duel=null, held=false, closed=false;
  let route=null, waypoint=0, stuck=0, room=null;
  const visit={
    position, velocity, signal, step, stop, walk,
    attach(point,object) {
      if (!player || closed) throw new Error("Attach props during an active visit");
      return player.attach(point,object);
    },
    get player() { return player; },
    get arrival() { return arrival; },
    get room() { return room; },
    get duel() { return duel; },
    get actions() { return player?.actions; },
    get walking() { return !!route; },
    get paused() { return held; },
    broadcastFrame() { channel.broadcastFrame(!held && gameplayPublic?.(visit)===true ? canvas : null); },
    get speed() { return player.state.speed; },
    leave() { channel.leave(); }
  };

  function focus() { canvas.focus({preventScroll:true}); }
  function stop() { route=null; }
  function walk(points) {
    if (!player || closed || held || player.actions?.active || player.cave.pet?.drive || !points?.length) return false;
    route=points;
    waypoint=stuck=0;
    return true;
  }
  function hold() {
    const on=!!paused?.(visit);
    if (held===on) return;
    held=on;
    if (held) stop();
    player.pause(held);
    root.classList.toggle("ooga-paused",held);
    if (!held) focus();
  }
  function controls() {
    if (held) return;
    player.actions?.refresh();
    const mode=player.pilot.view==="first-person" ? "3rd person" : "1st person";
    if (view.textContent!==mode) view.textContent=mode;
  }
  function perspective() {
    hold();
    if (held) return;
    if (player.pilot.view==="first-person") player.pilot.exitClose();
    else player.pilot.enterClose();
    focus();
    controls();
  }
  function sync(dt) {
    const p=player.cave.root.position;
    velocity.copy(position);
    position.set(p.x,p.y-player.cave.baseY,p.z);
    velocity.subVectors(position,velocity).multiplyScalar(dt>0 ? 1/dt : 0);
    player.applyCamera(camera);
    camera.updateMatrixWorld();
  }
  function step(dt) {
    if (closed || !player) return;
    hold();
    if (route && (player.pilot.controls.moving() || player.cave.pet?.drive)) stop();
    if (route) {
      const p=route[waypoint];
      if (Math.hypot(p.x-position.x,p.z-position.z)<.3 && ++waypoint===route.length) stop();
    }
    player.step(dt,route && route[waypoint],sync);
    if (closed) return;
    if (route) {
      stuck=player.state.speed<.05 ? stuck+dt : 0;
      if (stuck>1.1) { stop(); options.hint?.("The way is blocked. Try a different approach."); }
    }
    controls();
  }
  function draw(now) {
    if (closed) return;
    raf=host.requestAnimationFrame(draw);
    if (doc.hidden) { last=undefined; return; }
    if (last!==undefined && now-last<1000/60-.5) return;
    const dt=last===undefined ? 0 : Math.min(.05,(now-last)/1000);
    last=now;
    step(dt);
    if (!closed) {
      frame(dt,visit);
      visit.broadcastFrame();
    }
  }
  const channel=connectOogaLand({
    gameSound,
    resize(w,h) {
      width=w;
      height=h;
      if (resize) resize(w,h);
      else renderer.setSize(w,h);
      player?.resize(w,h);
    },
    open(bytes,look) {
      arrival=look.arrival;
      player=sdk.open(bytes,{...options,...look,canvas,width,height,jump:el("jump")});
      scene.add(player.pose);
      return player;
    },
    start() {
      sync(0);
      view.addEventListener("click",perspective,{signal});
      if (action || ability) player.bindActions({action,ability,stop,check:hold},visit);
      bar.hidden=false;
      focus();
      ready?.(visit);
      if (closed) return;
      hold();
      controls();
      if (frame) raf=host.requestAnimationFrame(draw);
    },
    changed() { sync(0); changed?.(visit); controls(); },
    roomChanged(snapshot) { room=snapshot; roomChanged?.(room,visit); },
    roomPulse(event) { roomPulse?.(event,visit); },
    duelChanged(snapshot) { duel=snapshot; duelChanged?.(duel,visit); },
    dispose() {
      duel=null;
      room=null;
      closed=true;
      if (raf!==undefined) host.cancelAnimationFrame(raf);
      listeners.abort();
      stop();
      bar.hidden=true;
      root.classList.remove("ooga-paused");
      try { dispose?.(visit); } finally { renderer.dispose(); }
    }
  },host);
  return visit;
}
