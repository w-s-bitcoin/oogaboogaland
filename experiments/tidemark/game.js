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

  $("jump").after($("attack-hud"));
  const gatePose = new T.Group();
  showcase.add(gatePose);
  const linked = original.length===0;
  let innerWidth=window.innerWidth, innerHeight=window.innerHeight;
  let channel, parked=false, receipt=0, nextFrame;
  const incoming = new URLSearchParams(location.hash.slice(1));
  const preferences = new Map();
  for (const destination of [island,sea]) if (destination) {
    preferences.set(destination,{pets:true,weapons:"visitor",jetpack:true,abilities:true});
  }
  let rig, sdk, mallet, bananas, lastTime, audio, hintUntil=0, time=0, rungAt=-10, impact=1;
  let preview=false, walkToBell=false, revision=0, updating=false;
  const guide = {x:0,z:island.bellZ};
  const action = $("action"), originalLabel = "Press U in the land to update your look. Files stay local.";
  const picker = lookPicker($,(patch,sequence=++revision)=>rig.updateAppearance(patch,sequence));
  function reportLook() {
    if (!rig.state.fitted) return "Some pieces don’t fit this Ooga. Its own design is preserved.";
    if (!$("pets").checked) return "This land has pets turned off. Your selection is saved for the other land.";
    return "Load a movement, pet, equipment or outfits JSON file. Changes stay in this visit.";
  }
  function tab(appearance) {
    $("setup").hidden = appearance;
    $("appearance").hidden = !appearance;
    $("choices").setAttribute("aria-pressed",!appearance);
    $("dress").setAttribute("aria-pressed",appearance);
    if (appearance) picker.render(rig);
    $("note").textContent = appearance ? reportLook() : rig.signatureKey==="u" ?
      "Drop your updated look into the land. Files stay local." : originalLabel;
    if (linked) $("note").textContent="Your look follows OBL. These rules apply only in "+$("title").textContent+".";
    measurePanel();
  }
  $("dress").onclick = ()=>tab(true);
  $("choices").onclick = ()=>tab(false);
  $("appearance").onchange = e=>{
    const field = e.target, valid = field.validity.valid && (field.value!=="" || field.tagName==="SELECT");
    if (valid) picker.select(field.id);
    rig.step(1/60);
    landRules();
    present();
    tab(true);
    if (!valid) $("note").textContent = "Choose a whole number in the allowed range.";
  };
  const position = () => rig.cave.root.position;
  function hint(text) {
    $("hint").textContent = text;
    $("hint").hidden = false;
    hintUntil = time + 2;
  }
  let portraitRoom = 1;
  function measurePanel() {
    portraitRoom = $("panel").getBoundingClientRect().top / innerHeight;
    if (preview && innerWidth/innerHeight<=1.1)
      camera.setViewOffset(innerWidth,innerHeight,0,innerHeight*(1-portraitRoom)/2,innerWidth,innerHeight);
    else if (camera.view?.enabled) camera.clearViewOffset();
  }
  function fit() {
    renderer.setPixelRatio(Math.min(devicePixelRatio,1.75));
    renderer.setSize(innerWidth,innerHeight,false);
    camera.aspect = innerWidth/innerHeight;
    if (preview) { measurePanel(); camera.fov = camera.aspect<=1.1 ? 57 : 46; camera.near = 0.045; }
    else if (camera.view?.enabled) camera.clearViewOffset();
    camera.updateProjectionMatrix();
    rig?.resize(innerWidth,innerHeight);
  }
  function resize(width,height) {
    if (!Number.isInteger(width) || !Number.isInteger(height) || width<1 || height<1 || width>16384 || height>16384) return;
    innerWidth=width;
    innerHeight=height;
    if (linked) {
      document.body.style.width=width+"px";
      document.body.style.height=height+"px";
    }
    fit();
  }
  if (!linked) window.addEventListener("resize",()=>resize(window.innerWidth,window.innerHeight));
  // Local practice supplies, never drawn from the shared pile or a player's account.
  const reloadPolicy = {
    near(cave) {
      const p = cave.root.position;
      return cave.weapon.secondaryOwned && p.y-cave.baseY<=bananas.position.y+1.2 &&
        Math.hypot(p.x-bananas.position.x,p.z-bananas.position.z)<1.85;
    },
    available:()=>true, consume() {}
  };
  function practicePile() {
    const pile = new T.Group(), fruit = sdk.bananaGeometry(), skin = new T.MeshLambertMaterial({vertexColors:true});
    pile.position.set(1.16,0.075,0);
    for (let i=0;i<6;i++) {
      const banana = new T.Mesh(fruit,skin);
      banana.scale.setScalar(0.68);
      banana.rotation.y = i*1.23;
      banana.position.y = i*0.067;
      pile.add(banana);
    }
    return pile;
  }
  function showSignature() {
    const button = $("signature"), label = rig.signatureLabel;
    button.hidden = !label || !!rig.cave.pet?.drive;
    if (label) {
      button.textContent = rig.signatureKey.toUpperCase();
      button.title = label + " (" + button.textContent + ")";
      button.setAttribute("aria-label",button.title);
    }
  }
  function rulesForLand() {
    const rules = preferences.get(world);
    return {...rules,primary:rules.weapons==="local" ? mallet : null};
  }
  function landRules() {
    const rules = rulesForLand();
    rig.enter(rules);
    $("pets").checked = rules.pets;
    $("weapon").value = rules.weapons;
    $("jetAllowed").checked = rules.jetpack;
    $("abilities").checked = rules.abilities;
    showSignature();
    bananas.visible = rules.weapons==="visitor";
    land.add(bananas);
    const pet = rig.companion==="python-ground-v1" ? "Slithering python" : sdk.pets[rig.companion];
    const hat=linked && rig.hat ? sdk.hats.find(item=>item.id===rig.hat.item) : null;
    $("summary").textContent = rig.handle + (hat ? " · "+hat.label : "") + (pet ? " · "+pet : "") + (rig.movements ? " · Custom motion" : "");
  }
  function load(bytes,appearance,expectedDigest) {
    const previousView=rig?.pilot.viewState();
    rig?.dispose();
    sdk = createOogaSDK(T);
    mallet = bellMallet(sdk);
    bananas ||= practicePile();
    rig = sdk.open(bytes,{
      expectedDigest,
      appearance:appearance || picker.init(sdk,bytes===original,bytes===guest),
      rules:rulesForLand(), equipment:true, jetpack:true, spare:true, reloadPolicy,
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
  }
  // A follower can be several metres behind the player at the gate. Frame its
  // portrait beside the visitor, without touching its position in the simulation.
  function framePet() {
    const pet = rig.cave.pet, pose = rig.pose;
    if (!pet || rig.companion==="none" || pet.mount) return;
    const bounds = new T.Box3(), part = new T.Box3(), center = new T.Vector3();
    pose.updateMatrix();
    gatePose.updateMatrix();
    const stage = new T.Matrix4().multiplyMatrices(gatePose.matrix,pose.matrix);
    const facing = new T.Matrix4().makeRotationY(-0.58-pet.node.rotation.y);
    for (const mesh of pose.children) if (mesh.visible && mesh.userData.companion) {
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      mesh.matrix.premultiply(facing);
      bounds.union(part.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrix));
    }
    if (bounds.isEmpty()) return;
    bounds.getCenter(center);
    const width = Math.max(bounds.max.x-bounds.min.x,bounds.max.z-bounds.min.z);
    const scale = Math.min(1.15,1.5/width*(rig.petChoice?.size || 100)/100);
    const place = stage.invert().multiply(new T.Matrix4().makeTranslation(1,0,0.45))
      .multiply(new T.Matrix4().makeScale(scale,scale,scale))
      .multiply(new T.Matrix4().makeTranslation(-center.x,-bounds.min.y,-center.z));
    for (const mesh of pose.children) if (mesh.visible && mesh.userData.companion) {
      mesh.matrix.premultiply(place);
      mesh.matrixWorldNeedsUpdate = true;
    }
  }
  function present() {
    rig.pause(true);
    gatePose.add(rig.pose);
    const p=position();
    rig.pose.position.set(-p.x,rig.cave.baseY-p.y,-p.z);
    gatePose.rotation.y = -rig.cave.root.rotation.y+0.18;
    gatePose.scale.setScalar(Math.min(1.55,1.85/rig.cave.headOffset));
    gatePose.position.x = rig.companion==="none" ? 0 : -0.32;
    framePet();
    fit();
  }
  function leave(returning) {
    preview = true;
    walkToBell = false;
    landRules();
    $("hint").hidden = true;
    tab(false);
    $("gateTitle").textContent = linked ? "Land rules" : returning ? "Back at the gate" : "Choose your Ooga";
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
  $("quality").onclick = () => { switchLand(); canvas.focus(); };
  $("return").onclick = () => leave(true);
  $("avatar").onclick = () => leave(false);
  $("enter").onclick = start;
  $("gate").onkeydown = e => {
    if (e.key==="Escape" && e.target.tagName!=="SELECT" && !e.repeat) {
      e.preventDefault();
      e.stopPropagation();
      start();
    }
  };
  $("original").onclick = () => load(original);
  $("guest").onclick = () => load(guest);
  $("import").onclick = () => { updating=false; $("file").click(); };
  $("addLook").onclick = $("revise").onclick = () => { updating=true; $("file").click(); };
  $("file").onchange = e => {
    const file=e.target.files[0];
    e.target.value="";
    if (file) readCharacter(file,updating);
  };
  // A file dropped while moving stands in for a publication arriving mid-visit.
  canvas.addEventListener("dragover",e=>e.preventDefault());
  canvas.addEventListener("drop",e=>{
    e.preventDefault();
    if (!linked && !preview && e.dataTransfer.files.length===1) readCharacter(e.dataTransfer.files[0],true);
  });
  async function readCharacter(file,update) {
    const session=rig, sequence=++revision;
    let bytes;
    try { if (file.size<=sdk.maxBytes) bytes=await file.arrayBuffer(); } catch { bytes=null; }
    if (session!==rig || sequence!==revision) return;
    if (update) {
      let message=null, applied=false;
      try {
        if (bytes && bytes.byteLength<=48*1024) message=picker.read(new TextDecoder("utf-8",{fatal:true}).decode(bytes),sequence);
        applied=!!message || await rig.revise(bytes,sequence);
      } catch { /* Keep the last accepted body and appearance. */ }
      if (session!==rig || sequence!==revision) return;
      message ||= applied ? "Updated "+rig.handle+" in place." : "Choose a valid update for "+rig.handle+". Your last look is still active.";
      if (!preview) { hint(message); return; }
      if (applied) {
        rig.step(1/60);
        landRules();
        present();
        picker.render(rig);
        if (!rig.state.fitted) message=reportLook();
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
  $("jetAllowed").onchange = $("abilities").onchange = $("pets").onchange = $("weapon").onchange = () => {
    const rules=preferences.get(world);
    rules.pets=$("pets").checked;
    rules.jetpack=$("jetAllowed").checked;
    rules.abilities=$("abilities").checked;
    rules.weapons=$("weapon").value;
    landRules();
    rig.step(1/60);
    present();
    $("note").textContent="These rules apply only in "+$("title").textContent+".";
  };
  $("perspective").onclick = () => {
    if (rig.pilot.view==="first-person") rig.pilot.exitClose();
    else rig.pilot.enterClose();
    canvas.focus();
  };
  $("camera").onclick = () => { rig.pilot.resetCamera(); canvas.focus(); };
  $("signature").onclick = () => { rig.signature(); canvas.focus(); };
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
    else if (!linked && e.code==="KeyU" && rig.signatureKey!=="u") { updating=true; $("file").click(); }
    else if (e.code==="Backquote") $("meter").hidden=!$("meter").hidden;
    else if (e.code==="KeyV") wakeAudio();
  },true);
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

  function confirmLook() {
    channel.postMessage({op:"applied",sequence:receipt,fitted:rig.state.fitted,
      first:rig.pilot.view==="first-person",coast:world===sea});
    receipt=0;
  }
  let lastBody, driving = false;
  function frame(ms) {
    if (parked) return;
    nextFrame=requestAnimationFrame(frame);
    if (lastTime && ms-lastTime<15) return;
    const duration=lastTime ? (ms-lastTime)/1000 : 1/60, dt=Math.min(duration,0.07);
    lastTime=ms;
    time+=dt;
    if (preview) {
      const mobile=camera.aspect<=1.1;
      const size=mobile ? Math.min(0.85,camera.aspect*1.35,portraitRoom*1.2) : Math.min(1,camera.aspect*0.54);
      showcase.scale.setScalar(size);
      showcase.position.set(mobile ? -size*0.16 : camera.aspect*0.93,1-size,0);
      camera.position.set(0,1.45,mobile ? 5.1 : 4.65);
      camera.up.set(0,1,0);
      camera.lookAt(0,0.97,0);
      renderer.toneMapping = T.NoToneMapping;
      renderer.render(gate,camera);
      return;
    }
    if (walkToBell && (rig.cave.pet?.drive || rig.pilot.controls.moving() || Math.hypot(position().x,position().z-world.bellZ)<1.5)) walkToBell=false;
    guide.z=Math.abs(position().x)>1.2 ? position().z : world.bellZ;
    rig.step(dt,walkToBell ? guide : null);
    if (receipt) {
      landRules();
      confirmLook();
    }
    if (lastBody !== rig.cave.traits.baked || driving !== !!rig.cave.pet?.drive) {
      lastBody = rig.cave.traits.baked;
      driving = !!rig.cave.pet?.drive;
      action.hidden = driving;
      showSignature();
    }
    rig.applyCamera(camera);
    if (walkToBell && !rig.state.speed) walkToBell=false;
    const weapon=rig.cave.weapon;
    const label=weapon.meleeHeld ? "Release to swing" : time-rungAt<2.6 ? "The bell is ringing!" :
      nearBell() ? preferences.get(world).weapons==="none" ? "Ring the bell" : "Hold to ring" :
      walkToBell ? "Stop walking" : "Walk to the bell";
    if ($("goal").textContent!==label) { $("goal").textContent=label; action.setAttribute("aria-label",label); }
    const view=rig.pilot.view==="first-person" ? "3rd person" : "1st person";
    if ($("perspective").textContent!==view) $("perspective").textContent=view;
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
  if (linked) {
    if (window.parent===window) { $("loading").hidden=false; $("loading").textContent="Open this land through the ₿IFRÖST directory."; return; }
    $("gateTabs").hidden=$("original").parentElement.hidden=$("import").parentElement.hidden=true;
    $("return").setAttribute("aria-label","Return to ₿IFRÖST");
    $("return").querySelector("span").textContent="₿IFRÖST";
    $("avatar").setAttribute("aria-label","Land rules");
    $("return").onclick=()=>{
      if (parked || !rig) return;
      const view=oogaView(rig.pilot);
      rig.pause(true);
      walkToBell=false;
      parked=true;
      cancelAnimationFrame(nextFrame);
      document.exitPointerLock?.();
      channel.postMessage({op:"return",view});
    };
    function enterLand(entry) {
      resize(entry.width,entry.height);
      if ((entry.land==="breakwater")!==(world===sea)) switchLand();
      parked=false;
      start();
      if (entry.held===1 || entry.held===2) rig.crew.selectWeapon(entry.held,rig.cave);
      // Bring pending equipment and pet changes up to date before taking control.
      rig.step(0);
      if (entry.view) adoptOogaView(rig.pilot,entry.view);
      lastTime=0;
      receipt=revision;
      nextFrame=requestAnimationFrame(frame);
    }
    // Serialize async body validation. Keep at most one newer snapshot, carrying
    // its body forward if a subsequent equipment-only message supersedes it.
    let applying=false, pending=null;
    const pair=new MessageChannel();
    channel=pair.port1;
    channel.onmessage=async({data:m})=>{
      if (m?.op==="resize") { resize(m.width,m.height); return; }
      if (m?.op==="check" && rig && !parked) {
        if (applying) return;
        receipt=revision;
        if (preview) confirmLook();
        return;
      }
      if (m?.op==="enter" && parked) { enterLand(m); return; }
      if (m?.op!=="look") return;
      const packet=m.packet;
      if (!Number.isSafeInteger(packet.sequence) || packet.sequence<=revision) return;
      revision=packet.sequence;
      if (!packet.bytes && pending?.bytes) {
        packet.bytes=pending.bytes;
        packet.digest=pending.digest;
      }
      pending=packet;
      if (applying) return;
      applying=true;
      try {
        while (pending) {
          const {bytes,digest,sequence,appearance}=pending;
          pending=null;
          if (!rig) {
            load(bytes,appearance,digest);
            revision=sequence;
            enterLand(m.entry);
          } else {
            const ok=bytes ? await rig.revise(bytes,sequence,digest,appearance) : rig.updateAppearance(appearance,sequence);
            if (!ok) throw new Error("Invalid publication");
            receipt=sequence;
            if (preview && !parked) {
              rig.step(1/60);
              landRules();
              present();
              confirmLook();
            }
          }
        }
      } catch { channel.postMessage({op:"failed"}); }
      finally { applying=false; }
    };
    window.parent.postMessage("ooga.preview.1",location.origin,[pair.port2]);
    window.addEventListener("pagehide",()=>{ cancelAnimationFrame(nextFrame); channel.close(); rig?.dispose(); },{once:true});
    return;
  }
  if (sea && location.pathname.endsWith("/breakwater.html")) switchLand();
  load(original);
  fit();
  if (incoming.has("gate")) leave(false);
  nextFrame=requestAnimationFrame(frame);
})();
