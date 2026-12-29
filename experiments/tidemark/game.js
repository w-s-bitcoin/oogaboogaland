// Single-player loop. The gate is a second local scene, with no world connection or session.
(async () => {
  "use strict";
  const T = THREE, $ = id => document.getElementById(id), canvas = $("view");
  const context = canvas.getContext("webgl2", { antialias: true, alpha: false });
  if (!context) { $("fatal").hidden = false; $("island").hidden = true; return; }
  const renderer = new T.WebGLRenderer({ canvas, context, antialias: true });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  const classic = new T.Scene(), island = makeIsland(classic), camera = new T.PerspectiveCamera(46,1,0.045,160);
  let land = classic, world = island, coast, sea, elapsed = 0, frames = 0;
  if (typeof makeBreakwater !== "undefined") {
    $("loading").hidden = false;
    coast = new T.Scene();
    sea = await makeBreakwater(coast);
    $("loading").hidden = true;
    $("quality").hidden = false;
    $("landKey").hidden = false;
  }
  const gate = new T.Scene(), showcase = new T.Group();
  gate.background = new T.Color(0x122b3d);
  gate.add(showcase, new T.HemisphereLight(0xfff7e8,0xffd0bc,1.75));
  const key = new T.DirectionalLight(0xfff2da,2.1);
  key.position.set(5,6,4);
  gate.add(key);
  for (let i=0;i<4;i++) {
    const rim = new T.Mesh(new T.TorusGeometry(1.52+i*0.11,i === 0 ? 0.022 : 0.008,6,80),
      new T.MeshBasicMaterial({color: [0xffc965,0x3e9b98,0x256275,0x264859][i]}));
    rim.position.set(0.14,1,-0.74);
    showcase.add(rim);
  }
  const plinth = new T.Mesh(new T.CylinderGeometry(1.67,1.8,0.24,48),new T.MeshLambertMaterial({ color:0x235365 }));
  plinth.position.set(0.12,-0.125,0);
  showcase.add(plinth);
  const original = Uint8Array.from(atob($("playerData").textContent), c => c.charCodeAt(0));
  const guest = Uint8Array.from(atob($("guestData").textContent), c => c.charCodeAt(0));

  const gatePose = new T.Group();
  showcase.add(gatePose);
  const incoming = new URLSearchParams(location.hash.slice(1));
  const preferences = new Map();
  for (const destination of [island,sea]) if (destination) {
    preferences.set(destination,{pets:true,weapons:"visitor"});
  }
  let rig, sdk, mallet, lastTime, audio, hintUntil=0, time=0, rungAt=-10, impact=1;
  let preview=false, walkToBell=false, revision=0, updating=false;
  const guide = {x:0,z:island.bellZ};
  const action = $("action"), originalLabel = "Press U in the land to update your look. Files stay local.";
  const position = () => rig.cave.root.position;
  function hint(text) {
    $("hint").textContent = text;
    $("hint").hidden = false;
    hintUntil = time + 2;
  }
  function fit() {
    renderer.setPixelRatio(Math.min(devicePixelRatio,1.75));
    renderer.setSize(innerWidth,innerHeight,false);
    camera.aspect = innerWidth/innerHeight;
    if (preview) { camera.fov = camera.aspect<0.8 ? 57 : 46; camera.near = 0.045; }
    camera.updateProjectionMatrix();
    rig?.resize(innerWidth,innerHeight);
  }
  window.addEventListener("resize",fit);
  function rulesForLand() {
    const rules = preferences.get(world);
    return {pets:rules.pets,weapons:rules.weapons,primary:rules.weapons==="local" ? mallet : null};
  }
  function landRules() {
    const rules = rulesForLand();
    rig.enter(rules);
    $("pets").checked = rules.pets;
    $("weapon").value = rules.weapons;
    $("carry").hidden = rules.weapons==="none";
    $("summary").textContent = rig.handle + " · " + rig.version + (rig.companion==="python-ground-v1" ? " · Slithering python" : "");
  }
  function load(bytes) {
    const previousView=rig?.pilot.viewState();
    rig?.dispose();
    sdk = createOogaSDK(T);
    mallet = bellMallet(sdk);
    rig = sdk.open(bytes,{
      rules:rulesForLand(),
      canvas, jump:$("jump"), width:innerWidth, height:innerHeight, hint,
      spawn:{x:0,z:5.45}, groundAt:()=>0.067, walkable:(_x,_z,x,z)=>walkable(x,z),
      onStrike:power=>{ if (nearBell()) ringBell(power); }
    });
    revision = 0;
    landRules();
    $("name").textContent = rig.handle;
    $("original").setAttribute("aria-pressed",bytes===original);
    $("guest").setAttribute("aria-pressed",bytes===guest);
    $("note").textContent = originalLabel;
    land.add(rig.pose);
    rig.step(1/60);
    if (previousView) rig.pilot.adopt(previousView,false);
    else if (incoming.get("view")==="first-person") rig.pilot.enterClose();
    if (preview) present();
  }
  function switchLand() {
    if (!sea) { hint("Breakwater needs the two-land build (--coast)."); return; }
    if (preview) return;
    const detailed = land===classic;
    land = detailed ? coast : classic;
    world = detailed ? sea : island;
    const title = detailed ? "Breakwater" : "Tidemark";
    $("title").textContent = title;
    $("entry").textContent = "Enter " + title;
    document.title = title + " · Independent land";
    canvas.setAttribute("aria-label",title + ". Use WASD or arrow keys to move. Drag to look around.");
    $("quality").title = "Visit " + (detailed ? "Tidemark" : "Breakwater") + " (L)";
    if (rig) {
      rig.cancel();
      if (!walkable(position().x,position().z)) rig.crew.relocatePlayer({x:0,y:0.067,z:5.45},rig.cave.root.rotation.y);
      land.add(rig.pose);
      landRules();
    }
    walkToBell = false;
    elapsed = frames = 0;
    rungAt = -10;
    $("hint").hidden = true;
    $("note").textContent = originalLabel;
  }
  function present() {
    rig.pause(true);
    gatePose.add(rig.pose);
    const p=position();
    rig.pose.position.set(-p.x,rig.cave.baseY-p.y,-p.z);
    gatePose.rotation.y = -rig.cave.root.rotation.y+0.18;
    gatePose.scale.setScalar(Math.min(1.55,1.85/rig.cave.headOffset));
    gatePose.position.x = rig.companion==="none" ? 0 : -0.32;
    fit();
  }
  function leave(returning) {
    preview = true;
    walkToBell = false;
    landRules();
    $("gateTitle").textContent = returning ? "Back at the gate" : "Choose your Ooga";
    $("gate").hidden = false;
    $("island").hidden = true;
    present();
    $("enter").focus({preventScroll:true});
  }
  function start() {
    preview = false;
    $("gate").hidden = true;
    $("island").hidden = false;
    rig.pose.position.set(0,0,0);
    land.add(rig.pose);
    rig.pause(false);
    fit();
    canvas.focus();
  }
  $("quality").onclick = switchLand;
  $("return").onclick = () => leave(true);
  $("avatar").onclick = () => leave(false);
  $("enter").onclick = start;
  $("original").onclick = () => load(original);
  $("guest").onclick = () => load(guest);
  $("import").onclick = () => { updating=false; $("file").click(); };
  $("revise").onclick = () => { updating=true; $("file").click(); };
  $("file").onchange = e => {
    const file=e.target.files[0];
    e.target.value="";
    if (file) readCharacter(file,updating);
  };
  // A file dropped while moving stands in for a publication arriving mid-visit.
  canvas.addEventListener("dragover",e=>e.preventDefault());
  canvas.addEventListener("drop",e=>{
    e.preventDefault();
    if (!preview && e.dataTransfer.files.length===1) readCharacter(e.dataTransfer.files[0],true);
  });
  async function readCharacter(file,update) {
    const session=rig, sequence=++revision;
    let bytes;
    try { if (file.size<=sdk.maxBytes) bytes=await file.arrayBuffer(); } catch { bytes=null; }
    if (session!==rig || sequence!==revision) return;
    if (update) {
      const applied=await rig.revise(bytes,sequence);
      if (session!==rig || sequence!==revision) return;
      const message=applied ? "Updated "+rig.handle+" in place." : "Choose a valid update for "+rig.handle+". Your last look is still active.";
      if (!preview) { hint(message); return; }
      if (applied) {
        rig.step(1/60);
        landRules();
        present();
      }
      $("note").textContent=message;
    } else if (preview) {
      try { sdk.inspect(bytes); }
      catch {
        $("note").textContent="Invalid or unsupported Ooga. Your current visitor is unchanged.";
        return;
      }
      load(bytes);
    }
  }
  $("pets").onchange = $("weapon").onchange = () => {
    const rules=preferences.get(world);
    rules.pets=$("pets").checked;
    rules.weapons=$("weapon").value;
    landRules();
    rig.step(1/60);
    present();
    $("note").textContent="These rules apply only in "+$("title").textContent+".";
  };
  $("perspective").onclick = () => {
    if (rig.pilot.closeWanted) rig.pilot.exitClose();
    else rig.pilot.enterClose();
    canvas.focus();
  };
  $("camera").onclick = () => { rig.pilot.resetCamera(); canvas.focus(); };
  $("carry").onclick = () => { rig.pilot.weaponMode(1); canvas.focus(); };
  function nearBell() { return Math.hypot(position().x,position().z-world.bellZ)<2.35; }
  function wakeAudio() {
    if (!window.AudioContext) return;
    audio ||= new AudioContext();
    if (audio.state === "suspended") audio.resume();
  }
  function ring() {
    if (!audio) return;
    const now = audio.currentTime;
    for (const ratio of [1,2.049,2.52,3.85,5.1]) {
      const osc = audio.createOscillator(), gain = audio.createGain();
      osc.frequency.value = 308*ratio;
      gain.gain.setValueAtTime(0,now);
      gain.gain.linearRampToValueAtTime(0.16*impact/ratio,now+0.009);
      gain.gain.exponentialRampToValueAtTime(0.0001,now+3.9/Math.sqrt(ratio));
      osc.connect(gain).connect(audio.destination);
      osc.start(now); osc.stop(now+4);
    }
  }

  function ringBell(power) {
    impact = 0.44+0.56*power;
    rungAt=time;
    ring();
  }
  function begin() {
    wakeAudio();
    if (!nearBell()) walkToBell = !walkToBell;
    else if (preferences.get(world).weapons==="none") ringBell(0.6);
    else {
      if (!rig.cave.weapon.primaryEquipped) rig.pilot.weaponMode(1);
      rig.attack(true);
    }
  }
  action.onpointerdown = e => {
    if (e.button!==0 || !e.isPrimary) return;
    e.preventDefault();
    action.setPointerCapture(e.pointerId);
    begin();
  };
  action.onpointerup = e => { if (e.isPrimary) rig.attack(false); };
  action.onpointercancel = () => rig.cancel();
  action.onclick = e => { if (!e.detail) { begin(); rig.attack(false); } };
  window.addEventListener("blur",()=>{ walkToBell=false; rig.cancel(); });
  // Land and file controls remain available when the pilot routes keys to the pet.
  window.addEventListener("keydown",e=>{
    if (e.repeat || e.defaultPrevented || preview || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.code==="KeyL" || e.key.toLowerCase()==="l") switchLand();
    else if (e.code==="KeyU") { updating=true; $("file").click(); }
  },true);
  window.addEventListener("keydown",e=>{
    if (e.repeat || e.defaultPrevented || preview || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.code==="Backquote") $("meter").hidden=!$("meter").hidden;
    else if (e.code==="Escape") leave(true);
    else {
      if (e.code==="KeyV") wakeAudio();
      if (rig.shortcut(e)) e.preventDefault();
    }
  });
  const obstacles = [[0,world.bellZ,1.1],[-4.31,-0.91,0.84],[4.7,-3.8,0.8],[-3.9,-5.72,0.8],[4.52,0.7,0.64],[5.22,-0.65,0.65]];
  for (const side of [-1,1]) {
    obstacles.push([side*1.72,world.bellZ,0.75],[side*1.98,-2.45,0.63],[side*1.98,1.12,0.63]);
  }
  function walkable(x,z) {
    if (land === coast && !sea.onDeck(x,z)) return false;
    if (!(Math.hypot(x,z+2)<5.67 || Math.abs(x)<1.68 && z>=2.8 && z<8.6)) return false;
    for (let i=0;i<obstacles.length;i++) {
      const o = obstacles[i];
      if (Math.hypot(x-o[0],z-o[1])<o[2]) return false;
    }
    return true;
  }

  function frame(ms) {
    requestAnimationFrame(frame);
    if (lastTime && ms-lastTime<15) return;
    const duration=lastTime ? (ms-lastTime)/1000 : 1/60, dt=Math.min(duration,0.07);
    lastTime=ms;
    time+=dt;
    if (preview) {
      const mobile=camera.aspect<=1.1;
      const size=mobile ? Math.min(0.85,camera.aspect*1.35) : Math.min(1,camera.aspect*0.54);
      showcase.scale.setScalar(size);
      showcase.position.set(mobile ? -size*0.16 : camera.aspect*0.93,mobile ? 2.1-size : 1-size,0);
      camera.position.set(0,1.45,mobile ? 5.1 : 4.65);
      camera.up.set(0,1,0);
      camera.lookAt(0,mobile ? 0.85 : 0.97,0);
      renderer.toneMapping = T.NoToneMapping;
      renderer.render(gate,camera);
      return;
    }
    if (walkToBell && (rig.pilot.controls.moving() || Math.hypot(position().x,position().z-world.bellZ)<1.5)) walkToBell=false;
    guide.z=Math.abs(position().x)>1.2 ? position().z : world.bellZ;
    rig.step(dt,walkToBell ? guide : null);
    rig.applyCamera(camera);
    if (walkToBell && !rig.state.speed) walkToBell=false;
    const weapon=rig.cave.weapon;
    const label=weapon.meleeHeld ? "Release to swing" : time-rungAt<2.6 ? "The bell is ringing!" :
      nearBell() ? preferences.get(world).weapons==="none" ? "Ring the bell" : "Hold to ring" :
      walkToBell ? "Stop walking" : "Walk to the bell";
    if ($("goal").textContent!==label) { $("goal").textContent=label; action.setAttribute("aria-label",label); }
    const view=rig.pilot.closeWanted ? "3rd person" : "1st person";
    if ($("perspective").textContent!==view) $("perspective").textContent=view;
    if ($("carry").getAttribute("aria-pressed")!==String(weapon.primaryEquipped)) $("carry").setAttribute("aria-pressed",weapon.primaryEquipped);
    if (weapon.meleeHeld || $("bar").style.transform!=="scaleX(0)") $("bar").style.transform="scaleX("+(weapon.meleeHeld ? weapon.meleeCharge : 0)+")";
    if (time>hintUntil && !$("hint").hidden) $("hint").hidden=true;
    world.update(time,time-rungAt,impact);
    renderer.toneMapping = land === coast ? T.ACESFilmicToneMapping : T.NoToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.render(land,camera);
    if (!$("meter").hidden) {
      elapsed += duration;
      frames++;
      if (elapsed >= 1) {
        const stats = renderer.info.render;
        $("meter").textContent = Math.round(frames/elapsed) + " fps · " + stats.triangles.toLocaleString("en-US") +
          " triangles · " + stats.calls + " calls";
        frames = elapsed = 0;
      }
    }
  }
  if (sea && location.pathname.endsWith("/breakwater.html")) switchLand();
  load(original);
  fit();
  if (incoming.has("gate")) leave(false);
  requestAnimationFrame(frame);
})();
