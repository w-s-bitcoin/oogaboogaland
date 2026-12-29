// Single-player loop. The gate is a second local scene, with no world connection or session.
(() => {
  "use strict";
  const T = THREE, $ = id => document.getElementById(id), canvas = $("view");
  const context = canvas.getContext("webgl2", { antialias: true, alpha: false });
  if (!context) { $("fatal").hidden = false; $("island").hidden = true; return; }
  const renderer = new T.WebGLRenderer({ canvas, context, antialias: true });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  const land = new T.Scene(), world = makeIsland(land), camera = new T.PerspectiveCamera(46,1,0.045,160);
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
  const player = new T.Group(), pressed = new Set();
  const original = Uint8Array.from(atob($("playerData").textContent), c => c.charCodeAt(0));
  const guest = Uint8Array.from(atob($("guestData").textContent), c => c.charCodeAt(0));
  let rig, preview = false, holding = true, walkToBell = false, ringing = false;
  let say = "", lastTime, time = 0, yaw = 0, pitch = 0.168, distance = 5.7, facing = -0.23;
  let joyX = 0, joyY = 0, joyId = null, lookId = null, lookX, lookY;
  let charging = false, strength = 0, impact = 1, swingAt = -10, rungAt = -20, audio;
  const clamp = (v,lo,hi) => Math.max(lo,Math.min(hi,v));
  function fit() {
    renderer.setPixelRatio(Math.min(devicePixelRatio,1.75));
    renderer.setSize(innerWidth,innerHeight,false);
    camera.aspect = innerWidth/innerHeight;
    camera.fov = camera.aspect<0.8 ? 57 : 46;
    camera.updateProjectionMatrix();
  }
  fit();
  window.addEventListener("resize",fit);
  function start() {
    land.add(player);
    player.position.set(0,0.075,5.45);
    yaw = 0; pitch = 0.168; facing = -0.23; distance = 5.7;
    player.rotation.y = facing;
    if (rig.pet) {
      land.add(rig.pet);
      rig.pet.position.set(1.34,0.075,5.26);
      rig.pet.rotation.y = -0.46;
    }
    $("gate").hidden = true;
    $("island").hidden = false;
    preview = false;
    canvas.focus();
  }
  function choose(bytes) {
    let next, note = "Appearance only. Your file stays on this device.";
    try { next = OogaThree.create(bytes); }
    catch {
      next = OogaThree.create(guest);
      bytes = guest;
      note = "Invalid or unsupported Ooga. Using the local guest instead.";
    }
    rig?.dispose();
    rig = next;
    player.add(rig.actor);
    $("name").textContent = rig.handle;
    $("summary").textContent = rig.handle + "  ·  " + rig.version + (rig.capabilities.companion === "python-ground-v1" ? "  ·  Slithering python" : "  ·  Three.js");
    $("original").setAttribute("aria-pressed",bytes===original);
    $("guest").setAttribute("aria-pressed",bytes===guest);
    $("note").textContent = note;
    if (preview) displayRig();
  }
  function displayRig() {
    showcase.add(player);
    player.position.set(rig.pet ? -0.33 : 0,0,0);
    player.rotation.y = 0.18;
    if (rig.pet) {
      showcase.add(rig.pet);
      rig.pet.position.set(1.21,0,0.13);
      rig.pet.rotation.y = -0.63;
    }
  }
  function leave(returning) {
    clearControls();
    preview = true;
    $("gateTitle").textContent = returning ? "Back at the gate" : "Choose your Ooga";
    $("gate").hidden = false;
    $("island").hidden = true;
    displayRig();
    $("enter").focus({preventScroll:true});
  }
  $("return").onclick = () => leave(true);
  $("avatar").onclick = () => leave(false);
  $("enter").onclick = start;
  $("original").onclick = () => choose(original);
  $("guest").onclick = () => choose(guest);
  $("import").onclick = () => $("file").click();
  $("file").onchange = async event => {
    const file = event.target.files[0];
    if (!file) return;
    event.target.value = "";
    let bytes;
    try { if (file.size <= OogaThree.maxBytes) bytes = await file.arrayBuffer(); }
    catch { bytes = null; }
    if (preview) choose(bytes || new Uint8Array());
  };
  function carry() {
    holding = !holding;
    $("carry").setAttribute("aria-pressed",holding);
  }
  function portrait() {
    facing = yaw - 0.21;
    walkToBell = false;
    distance = distance<4.5 ? 5.7 : 4.2;
    pitch = 0.14;
  }
  $("carry").onclick = carry;
  $("camera").onclick = portrait;
  function bellDistance() { return Math.hypot(player.position.x,player.position.z-world.bellZ); }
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
  function begin() {
    if (preview || charging || time-swingAt<0.48) return;
    wakeAudio();
    charging = true;
    strength = 0;
    if (!holding) carry();
  }
  function release() {
    if (!charging) return;
    charging = false;
    impact = 0.44 + 0.56*strength;
    swingAt = time;
    if (bellDistance()<2.35) {
      facing = Math.atan2(-player.position.x,world.bellZ-player.position.z);
      ringing = true;
    }
    strength = 0;
    $("bar").style.transform = "scaleX(0)";
  }
  function clearControls() {
    pressed.clear();
    joyX = joyY = strength = 0;
    lookId = joyId = null;
    walkToBell = charging = ringing = false;
    $("stick").style.transform = "none";
    $("bar").style.transform = "scaleX(0)";
  }
  window.addEventListener("blur",clearControls);
  document.addEventListener("visibilitychange",clearControls);
  window.addEventListener("keydown",e => {
    if (e.altKey || e.ctrlKey || e.metaKey || preview) return;
    const k = e.code;
    if (k === "Space" && e.target.tagName === "BUTTON" && e.target.matches(":focus-visible")) return;
    if (k === "Space" || k.startsWith("Arrow")) e.preventDefault();
    if (e.repeat) return;
    pressed.add(k);
    if (k === "Escape") leave(true);
    if (k === "KeyV") portrait();
    if (k === "KeyF") carry();
    if (k === "Space") begin();
  });
  window.addEventListener("keyup",e => {
    pressed.delete(e.code);
    if (e.code === "Space") release();
  });
  const action = $("action");
  action.onpointerdown = e => {
    if (e.button!==0) return;
    e.preventDefault();
    action.setPointerCapture(e.pointerId);
    if (bellDistance()>=2.35) walkToBell = !walkToBell;
    else begin();
  };
  action.onpointerup = release;
  action.onpointercancel = clearControls;
  action.onclick = e => {
    if (e.detail) return;
    if (bellDistance()>=2.35) walkToBell = !walkToBell;
    else { begin(); release(); }
  };
  canvas.onpointerdown = e => {
    if (e.button!==0 || preview || lookId!==null) return;
    lookId = e.pointerId;
    lookX = e.clientX; lookY = e.clientY;
    canvas.setPointerCapture(lookId);
  };
  canvas.onpointermove = e => {
    if (lookId!==e.pointerId) return;
    yaw -= (e.clientX-lookX)*0.006;
    pitch = clamp(pitch+(e.clientY-lookY)*0.005,0.035,1.08);
    lookX = e.clientX; lookY = e.clientY;
  };
  canvas.onlostpointercapture = () => { lookId = null; };
  canvas.onwheel = e => { distance = clamp(distance+e.deltaY*0.005,2.9,8.8); };
  const joystick = $("joystick");
  joystick.onpointerdown = e => {
    if (joyId!==null) return;
    joyId = e.pointerId;
    joystick.setPointerCapture(joyId);
    joystick.onpointermove(e);
  };
  joystick.onpointermove = e => {
    if (joyId!==e.pointerId) return;
    const box = joystick.getBoundingClientRect();
    const x = e.clientX-box.left-box.width/2, y = e.clientY-box.top-box.height/2, range = Math.max(36, Math.hypot(x,y));
    joyX = x/range; joyY = y/range;
    $("stick").style.transform = "translate("+joyX*31+"px,"+joyY*31+"px)";
  };
  joystick.onlostpointercapture = () => { joyId = null; joyX = joyY = 0; $("stick").style.transform = "none"; };
  const obstacles = [[0,world.bellZ,1.1],[-4.31,-0.91,0.84],[4.7,-3.8,0.8],[-3.9,-5.72,0.8],[4.52,0.7,0.64],[5.22,-0.65,0.65]];
  for (const side of [-1,1]) {
    obstacles.push([side*1.72,world.bellZ,0.75],[side*1.98,-2.45,0.63],[side*1.98,1.12,0.63]);
  }
  function walkable(x,z) {
    if (!(Math.hypot(x,z+2)<5.67 || Math.abs(x)<1.68 && z>=2.8 && z<8.6)) return false;
    for (let i=0;i<obstacles.length;i++) {
      const o = obstacles[i];
      if (Math.hypot(x-o[0],z-o[1])<o[2]) return false;
    }
    return true;
  }
  const down = (a,b) => +(pressed.has(a) || pressed.has(b));
  function move(dt) {
    const p = player.position;
    const h = joyX+down("KeyD","ArrowRight")-down("KeyA","ArrowLeft");
    const v = joyY+down("KeyS","ArrowDown")-down("KeyW","ArrowUp");
    let x = h*Math.cos(yaw)+v*Math.sin(yaw), z = v*Math.cos(yaw)-h*Math.sin(yaw);
    if (x || z) walkToBell = false;
    if (walkToBell) {
      if (bellDistance()<1.61) walkToBell = false;
      else {
        // Return to the open central lane before passing a row of lanterns.
        x = -p.x; z = Math.abs(p.x)>1.16 ? 0 : world.bellZ-p.z;
      }
    }
    const length = Math.hypot(x,z), rate = pressed.has("ShiftLeft") ? 5.4 : 3.1;
    const step = dt*rate/Math.max(1,length), x0=p.x, z0=p.z;
    if (length>0) {
      const target = Math.atan2(x,z);
      facing += Math.atan2(Math.sin(target-facing),Math.cos(target-facing))*(1-Math.exp(-dt*19));
      if (walkable(p.x+x*step,p.z)) p.x += x*step;
      if (walkable(p.x,p.z+z*step)) p.z += z*step;
    }
    const speed = Math.hypot(p.x-x0,p.z-z0)/dt;
    player.rotation.y = facing;
    if (rig.pet) {
      const pet = rig.pet, tx = p.x + Math.cos(facing)*1.1-Math.sin(facing)*0.76;
      const tz = p.z-Math.sin(facing)*1.1-Math.cos(facing)*0.76;
      const lag = 1-Math.exp(-dt*4.35);
      pet.position.x += (clamp(tx,p.z>3 ? -1.6 : -5.75,p.z>3 ? 1.6 : 5.75)-pet.position.x)*lag;
      pet.position.z += (Math.min(8.37,tz)-pet.position.z)*lag;
      pet.rotation.y += Math.atan2(Math.sin(facing-pet.rotation.y),Math.cos(facing-pet.rotation.y))*lag;
    }
    if (walkToBell && !speed) walkToBell = false;
    return speed;
  }
  function frame(ms) {
    requestAnimationFrame(frame);
    if (lastTime && ms-lastTime<15) return;
    const dt = lastTime ? Math.min((ms-lastTime)/1000,0.07) : 1/60;
    lastTime = ms;
    time += dt;
    if (preview) {
      rig.animate(dt,time,0,0,0,holding);
      const mobile = camera.aspect<=1.1;
      const size = mobile ? Math.min(0.85, camera.aspect*1.35) : Math.min(1,camera.aspect*0.54);
      showcase.scale.setScalar(size);
      showcase.position.set(mobile ? -size*0.16 : camera.aspect*0.93,mobile ? 2.1-size : 1-size,0);
      camera.position.set(0,1.45,mobile ? 5.1 : 4.65);
      camera.lookAt(0,mobile ? 0.85 : 0.97,0);
      renderer.render(gate,camera);
      return;
    }
    const speed = move(dt);
    if (charging) {
      strength = Math.min(1,strength+dt*1.5);
      $("bar").style.transform = "scaleX("+strength+")";
    }
    const swing = time-swingAt;
    if (ringing && swing>=0.12) {
      ringing = false; rungAt = time; ring();
    }
    const near = bellDistance()<2.35;
    const label = charging ? "Release to swing" : time-rungAt<2.6 ? "The bell is ringing!" :
      near ? "Hold to ring" : walkToBell ? "Stop walking" : "Walk to the bell";
    if (say!==label) {
      say = label;
      $("goal").textContent = label;
      action.setAttribute("aria-label",label);
    }
    rig.animate(dt,time,speed,strength,swing<0.37 ? impact*Math.sin(swing*8.49) : 0,holding);
    if (rig.pet) rig.pet.position.y = 0.066;
    world.update(time,time-rungAt,impact);
    const p = player.position, r = distance*(camera.aspect<0.8 ? 1.18 : 1);
    camera.position.set(p.x+Math.sin(yaw)*Math.cos(pitch)*r,1.35+Math.sin(pitch)*r,p.z+Math.cos(yaw)*Math.cos(pitch)*r);
    camera.lookAt(p.x,1.35,p.z);
    renderer.render(land,camera);
  }
  choose(original);
  if (location.hash === "#gate") leave(false);
  else start();
  requestAnimationFrame(frame);
})();
