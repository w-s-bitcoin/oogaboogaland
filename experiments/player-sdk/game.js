// Connect an existing Three.js game. Its world, collision and rendering stay local.
// Use visit.step(dt) in the game's loop, or supply frame() to run one SDK-owned loop.
function attachOogaGame(THREE, {
  scene, camera, renderer, canvas=renderer.domElement, resize, ready, changed, dispose,
  frame, paused, action, ...options
}, host=window) {
  if (!(scene instanceof THREE.Scene) || !(camera instanceof THREE.PerspectiveCamera))
    throw new Error("Use the supplied THREE instance for the scene and perspective camera");
  const sdk=createOogaSDK(THREE,host);
  const doc=host.document, el=id=>doc.getElementById(id);
  const root=el("land-root"), bar=el("ooga-actions"), button=el("ooga-action"), view=el("ooga-view");
  const listeners=new AbortController(), signal=listeners.signal;
  const position=new THREE.Vector3(), velocity=new THREE.Vector3();
  let player, width, height, last, raf, held=false, closed=false;
  let route=null, waypoint=0, stuck=0;
  const visit={
    position, velocity, signal, step, stop, walk,
    attach(point,object) {
      if (!player || closed) throw new Error("Attach props during an active visit");
      return player.attach(point,object);
    },
    get player() { return player; },
    get walking() { return !!route; },
    get paused() { return held; },
    get speed() { return player.state.speed; },
    leave() { channel.leave(); }
  };

  function focus() { canvas.focus({preventScroll:true}); }
  function stop() { route=null; }
  function walk(points) {
    if (!player || closed || held || player.cave.pet?.drive || !points?.length) return false;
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
    const label=action?.label(visit) || "";
    if (button.textContent!==label) button.textContent=label;
    if (button.hidden!==!label) button.hidden=!label;
    const mode=player.pilot.view==="first-person" ? "3rd person" : "1st person";
    if (view.textContent!==mode) view.textContent=mode;
  }
  function interact() {
    hold();
    if (held || button.hidden) return;
    focus();
    action.run(visit);
    hold();
    controls();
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
    player.step(dt,route && route[waypoint]);
    if (route) {
      stuck=player.state.speed<.05 ? stuck+dt : 0;
      if (stuck>1.1) { stop(); options.hint?.("The way is blocked. Try a different approach."); }
    }
    sync(dt);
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
    frame(dt,visit);
  }
  const channel=connectOogaLand({
    resize(w,h) {
      width=w;
      height=h;
      if (resize) resize(w,h);
      else renderer.setSize(w,h);
      player?.resize(w,h);
    },
    open(bytes,look) {
      player=sdk.open(bytes,{...options,...look,canvas,width,height,jump:el("jump")});
      scene.add(player.pose);
      return player;
    },
    start() {
      sync(0);
      view.addEventListener("click",perspective,{signal});
      if (action) {
        button.addEventListener("click",interact,{signal});
        canvas.addEventListener("keydown",e=>{
          if (e.key!=="Enter" || e.defaultPrevented || e.repeat || e.ctrlKey || e.altKey || e.metaKey || held) return;
          e.preventDefault();
          interact();
        },{signal});
      }
      bar.hidden=false;
      focus();
      ready?.(visit);
      if (closed) return;
      hold();
      controls();
      if (frame) raf=host.requestAnimationFrame(draw);
    },
    changed() { sync(0); changed?.(visit); },
    dispose() {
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
