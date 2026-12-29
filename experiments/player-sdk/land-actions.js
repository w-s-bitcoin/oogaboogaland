// A land owns the effect and its contextual interaction. The pilot still owns
// the direction of input, and crew moves and collides the actual Ooga.
function landActions(player,canvas,{ability,action,check,stop},context,paused) {
  const {cave,crew}=player, signal=listeners.signal;
  const skill=ability && (ability.button || document.getElementById("ooga-ability"));
  const prompt=action && (action.button || document.getElementById("ooga-action"));
  const text=action?.text || prompt;
  const dash=ability?.dash, duration=ability?.duration ?? 0, cooldown=ability?.cooldown ?? duration;
  const turn=dash?.turn ?? 0, acceleration=dash?.acceleration ?? 0;
  const positive=n=>Number.isFinite(n) && n>0;
  if (ability && (!skill || typeof ability.label!=="string" || !ability.label.trim() ||
      !positive(duration) || !Number.isFinite(cooldown) || cooldown<duration ||
      dash && (!positive(dash.speed) || !Number.isFinite(turn) || turn<0 ||
        !Number.isFinite(acceleration) || acceleration<0)))
    throw new Error("Invalid land ability or missing ability button");
  if (action && (!prompt || typeof action.label!=="function" || typeof action.run!=="function"))
    throw new Error("Invalid land interaction or missing action button");

  let left=0, cool=0, heading=0, speed=0, requested=0, inputX=0, inputZ=0, held=null, shown;
  const unavailable=()=>signal.aborted || paused() || document.hidden || cave.pet?.drive || cave.grabbedBy;
  const eligible=()=>!unavailable() && !(dash && (cave.hop>0 || cave.jet?.thrust || cave.weapon.aiming)) &&
    (!ability.enabled || ability.enabled(context));
  function refresh() {
    if (signal.aborted) return;
    if (skill) {
      const seconds=left ? -1 : Math.ceil(cool);
      if (shown!==seconds) {
        shown=seconds;
        skill.textContent=left ? ability.activeLabel || ability.label : seconds ? ability.label+" · "+seconds : ability.label;
        skill.classList.toggle("ooga-active",left>0);
      }
      if (skill.hidden!==!!unavailable()) skill.hidden=!!unavailable();
      const disabled=cool>0 || !eligible();
      if (skill.disabled!==disabled) skill.disabled=disabled;
    }
    if (prompt) {
      const label=unavailable() ? "" : action.label(context);
      if (text.textContent!==label) text.textContent=label;
      if (prompt.hidden!==!label) prompt.hidden=!label;
      if (prompt.disabled!==!!left) prompt.disabled=!!left;
    }
  }
  function end(reason) {
    if (!left) return;
    left=0;
    ability.end?.(context,reason);
  }
  function release(cancelled) {
    if (held===null) return;
    held=null;
    action.release(context,cancelled);
  }
  function cancel() {
    release(true);
    end("cancelled");
    refresh();
  }
  function use() {
    if (!skill || signal.aborted) return false;
    check?.();
    if (left || cool || held!==null || !eligible()) return false;
    stop?.();
    left=duration;
    cool=cooldown;
    heading=cave.root.rotation.y;
    speed=0;
    canvas.focus({preventScroll:true});
    ability.start?.(context);
    check?.();
    refresh();
    return true;
  }
  function interact(source=null) {
    if (!prompt || signal.aborted) return false;
    check?.();
    // Recheck range at the moment of use, even if the last frame showed a button.
    if (unavailable() || left || held!==null || !action.label(context)) return false;
    canvas.focus({preventScroll:true});
    if (action.release) held=source ?? "tap";
    action.run(context);
    if (source===null) release(false);
    check?.();
    refresh();
    return true;
  }
  if (skill) {
    skill.title=ability.label+" (T · LB)";
    skill.setAttribute("aria-keyshortcuts","T");
    listen(skill,"click",use);
  }
  if (prompt) {
    prompt.setAttribute("aria-keyshortcuts","Enter");
    listen(prompt,"click",e=>{ if (!action.release || !e.detail) interact(); });
    listen(canvas,"keydown",e=>{
      if (e.key==="Enter" && !e.repeat && !e.defaultPrevented && !e.metaKey && !e.altKey && !e.ctrlKey &&
          interact("key")) e.preventDefault();
    });
    if (action.release) {
      window.addEventListener("keyup",e=>{ if (held==="key" && e.key==="Enter") release(false); });
      listen(prompt,"pointerdown",e=>{
        if (!e.isPrimary || e.button!==0 || !interact(e.pointerId)) return;
        e.preventDefault();
        prompt.setPointerCapture(e.pointerId);
      });
      const up=e=>{ if (held===e.pointerId) release(e.type!=="pointerup"); };
      for (const type of ["pointerup","pointercancel","lostpointercapture"]) listen(prompt,type,up);
    }
  }
  window.addEventListener("blur",cancel);
  listen(document,"visibilitychange",()=>{ if (document.hidden) cancel(); });

  // Capture the pilot's already camera-relative movement, including analog sticks.
  // Feed the timed impulse through native steer, never write a world position.
  const steer=crew.steer;
  if (dash) crew.steer=(x,z,view,forward,strafe,gain,peek)=>{
    inputX=x;
    inputZ=z;
    steer(x,z,view,forward,strafe,gain,peek);
  };
  function drive(dt) {
    if (held!==null && unavailable()) release(true);
    if (left && !eligible()) end("cancelled");
    if (!left || !dash || !dt) return false;
    const t=Math.min(left,dt);
    if (inputX || inputZ) {
      const delta=Math.atan2(inputX,inputZ)-heading;
      heading+=Math.atan2(Math.sin(delta),Math.cos(delta))*Math.min(1,t*turn);
    }
    // Integrate the speed ramp over the frame, including a partial final frame.
    const gain=acceleration ? 1-Math.exp(-acceleration*t) : 1;
    const distance=dash.speed*t-(acceleration ? (dash.speed-speed)*gain/acceleration : 0);
    speed+=(dash.speed-speed)*gain;
    requested=distance/dt;
    steer(Math.sin(heading),Math.cos(heading),0,1,0,requested/BL.pilot.WALK.speed);
    return true;
  }
  function tick(dt) {
    inputX=inputZ=0;
    if (paused() || !dt) return;
    cool=cool<=dt+1e-9 ? 0 : cool-dt;
    if (!left) return;
    if (dash && player.state.speed<requested*.45) end("blocked");
    else if (left<=dt+1e-9) end("complete");
    else left-=dt;
  }
  function dispose() {
    if (dash) crew.steer=steer;
    release(true);
    end("cancelled");
    cool=0;
    if (skill) skill.hidden=true;
    if (prompt) prompt.hidden=true;
  }
  const api=Object.freeze({use,interact:()=>interact(),cancel,refresh,
    get active(){return left>0;}, get remaining(){return left;}, get cooldown(){return cool;}});
  return {api,drive,tick,dispose};
}
