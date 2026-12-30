// Single visitor, as in scene-bifrost. The pilot owns input, movement, dolly and camera.
const reader = BL.characterBaked;
function decode(bytes) {
  if (!(bytes instanceof Uint8Array || bytes instanceof ArrayBuffer) || bytes.byteLength > reader.LIMITS.bytes)
    throw new Error("Invalid character bytes");
  const data = JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
  const error = reader.validate(data);
  if (error) throw new Error(error);
  return data;
}
// An uncustomized Ooga uses the same generated traits and model as the island.
// Only the host can request it explicitly. Bad bytes still fail validation.
function generated(identity) {
  const valid=s=>typeof s==="string" && /^[A-Za-z0-9-]{1,39}$/.test(s);
  if (!valid(identity?.handle) || !valid(identity.github)) throw new Error("Invalid default Ooga");
  return {handle:identity.handle,github:identity.github,generated:true,joined:1,lastCommit:1};
}
function open(bytes, { canvas, width, height, groundAt, waterAt, onSplash, walkable, spawn, jump, equipment = false, jetpack = false, spare = false, appearance = {}, expectedDigest, defaultOoga, reloadPolicy, rules = {pets:true,weapons:"visitor"}, hint = () => {}, onStrike = () => {}, aimSurface, absorbProjectile }) {
  const data = bytes===null ? undefined : decode(bytes);
  if (roster.length) throw new Error("Create a fresh player instance for a different visitor");
  // The registry applies an archived fit only to its exact pre-profile bake.
  // Compute the digest here, never take it from the visiting character.
  const digest = data ? BL.lifehash.hash(JSON.stringify(data)) : null;
  if (expectedDigest !== undefined && digest !== expectedDigest) throw new Error("Character digest mismatch");
  let look = appearanceOf(appearance,{equipment:checkEquipment({}),away:false}), lookDirty = true;
  const entry=data ? entryFor(data,digest) : generated(defaultOoga), name=entry.handle;
  BL.characters.add(entry);
  // The offline host replaces the room's two side feeds. The crew still samples the native clips.
  const remoteLooks=new WeakMap();
  BL.characterLive.movements = baked => baked===BL.characters.get(name).baked ? look.movements : remoteLooks.get(baked)?.movements;
  BL.characterLive.pet = baked => baked===BL.characters.get(name).baked ? look.pet : remoteLooks.get(baked)?.pet;
  roster.push({ name });
  const root = BL.scene.createNode(), camera = BL.scene.createCamera({fov:48,near:0.5,far:900});
  const up = {x:0,y:1,z:0};
  const view = BL.math.mat4.create();
  const renderer = {size:{width,height}, ray(px,py,c,out) {
    BL.math.mat4.lookAt(view,c.position,c.target,c.up || up);
    return BL.math.mat4.rayFromView(out,view,this.size.width,this.size.height,c.fov,c.position,px,py,c.orthoMix,c.orthoHeight);
  }};
  const noop = () => {};
  let policy = null, pendingStrike = -1, keySwing = false, paused = false, actions=null, hasAbility=false;
  function petShortcut(e) {
    if (!paused && policy && cave.petAway && !BL.controls.uiKey(e) && BL.controls.matches(e,"pet")) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) hint(policy.pets ? "Your pet is away." : "Pets are off in this land.");
    }
  }
  window.addEventListener("keydown",petShortcut,true);
  const hud = { el:{act:jump}, hint, toast:hint, setRosterRow:noop, setMode:noop, setAct:noop, setWeapon:noop, setMagazine:noop,
    setJetpack:noop, fadeDetachedName:noop, placeMic:noop, tooltip:{hide:noop,show:noop} };
  // Pilot callbacks drive the same buttons as a walking scene, including held attacks and fuel.
  if (equipment) Object.assign(hud,bindEquipment(canvas,jump,action));
  BL.hud = hud;
  const jetStatus = { owned:false, equipped:false, fuel:1, blocked:false };
  function jetpackStatus(body) {
    jetStatus.owned = !!body?.jetpackOwned && policy?.jetpack !== false;
    jetStatus.equipped = !!body?.jet;
    jetStatus.fuel = body?.jetFuel ?? 1;
    return jetStatus;
  }
  const hooks = {}, input = BL.interact.create({canvas, renderer, camera, hooks});
  const fx={...particles(root,camera), say:noop, hush:noop, damageNumber:noop, zzzAt:noop};
  const water=waterAt && swimming(groundAt,waterAt,onSplash,fx);
  const floor=water ? water.support : groundAt, cameraFloor=water ? water.surface : groundAt;
  const start = { yaw:0, pitch:FOLLOW.view.pitch, dist:FOLLOW.view.dist, target:{x:spawn.x,y:FOLLOW.y,z:spawn.z} };
  const pilot = BL.pilot.create({
    carry:true, renderer, canvas, camera, hud, jetpackStatus, presets:{start}, landing:"start", pitch:[PITCH_MIN,PITCH_MAX],
    dist:[DIST_MIN,DIST_MAX], follow:FOLLOW, clampTarget:noop,
    birdsEyeMin:BIRDS_EYE_MIN,
    // The hub's outdoor clip planes. The land supplies the floor beneath the camera.
    clampCamera(p,mix,clearance) {
      camera.near = mix>0.5 ? 0.1 : 0.5;
      p.y = Math.max(p.y, cameraFloor(p.x,p.z) + (clearance ?? 0.5));
    },
    close:{ ...CLOSE_VIEW, groundAt:floor, maxStep:BL.pilot.WALK.step }, coarse:host.matchMedia("(pointer: coarse)").matches
  });
  Object.assign(hooks,pilot.hooks);
  let duelAttack=null, loan=null;
  const shared = { root, input, hud, game:{}, world:{level:0}, playerName:name, weaponsEnabled:true, primaryCombo,
    // Crew reports committed primary swings on release. A negative charge is a rifle bash.
    onSwing(_,charge) {
      if (charge>=0) pendingStrike=charge;
      if (duelAttack && policy.weapons==="visitor") duelAttack(charge<0 ? "bash" : "swing");
    },
    onPlayerShot(_,from,to) {
      if (!duelAttack || policy.weapons!=="visitor") return;
      const x=to.x-from.x, y=to.y-from.y, z=to.z-from.z, length=Math.hypot(x,y,z);
      if (length>0) duelAttack([x/length,y/length,z/length]);
    },
    aimSurface, absorbProjectile,
    viewYaw:0, groundAt:floor, walkable, jetpackAllowed:()=>policy?.jetpack!==false, reloadPolicy:reloadPolicy || {near:()=>false, available:()=>false},
    fx };
  const crew = shared.crew = BL.crew.create(shared);
  pilot.bind(shared);
  const cave = crew.cavemen.get(name);
  if (!pilot.arrive(cave)) pilot.navigate({
    position:{x:spawn.x,y:floor(spawn.x,spawn.z,Infinity,Infinity,cave),z:spawn.z}, yaw:0, pitch:FOLLOW.view.pitch, dist:FOLLOW.view.dist
  });
  crew.configureWeapon(cave,1);
  if (jetpack) crew.setJetpackOwnership(cave,true,BL.hubModels.jetpack(),BL.hubModels.jetFlame());
  if (spare) crew.collectMagazine(cave);
  pilot.showAct();
  function toggleJetpack() {
    if (!policy.jetpack) { hint("Jetpacks are off in this land."); return; }
    if (!cave.jetpackOwned || cave.grabbedBy) return;
    if (cave.jet) crew.removeJetpack(cave);
    else crew.wearJetpack(cave,cave.jetpackGeometry,cave.jetpackFlameGeometry);
    pilot.showAct();
    hint(cave.jet ? "Jetpack on!" : "Jetpack off");
    if (cave.jetRecovering && cave.jet) hint("Fuel recovering · wait until the gauge is above 20%");
  }
  function signature() {
    if (paused || cave.pet?.drive) return false;
    if (!policy.abilities) { hint("Abilities are off in this land."); return false; }
    return crew.signature();
  }
  function action(name) {
    if (paused) return;
    if (name==="act") pilot.action();
    else if (name==="jetpack-toggle") toggleJetpack();
    else if (name==="mode-toggle") pilot.modeAction(name);
    else pilot.weaponAction(name);
  }
  const owner = BL.characters.ownerOf(name);
  let newest = 0;
  // Local stand-in for ordered notifications. Validate before touching any live object.
  // The real room would authenticate the publisher, revision and destination.
  function canUpdate(sequence) {
    return !listeners.signal.aborted && Number.isSafeInteger(sequence) && sequence>newest;
  }
  function updateAppearance(changes, sequence) {
    if (!canUpdate(sequence)) return false;
    try { look = appearanceOf(changes,look); } catch { return false; }
    newest = sequence;
    lookDirty = true;
    return true;
  }
  async function revise(bytes, sequence, expectedDigest, changes = {}, defaultOoga) {
    if (!canUpdate(sequence)) return false;
    let next, nextLook, who;
    try {
      if (bytes===null) who=generated(defaultOoga);
      else { next = decode(bytes); who=next.character; }
      nextLook = appearanceOf(changes,look);
    } catch { return false; }
    if (who.handle !== name || (who.github || who.handle).toLowerCase() !== owner) return false;
    newest = sequence;
    const digest = next ? await reader.sha256(JSON.stringify(next)) : null;
    if (listeners.signal.aborted || sequence !== newest ||
        expectedDigest !== undefined && digest !== expectedDigest) return false;
    // Stage the model exactly as a hosted OBL publication does. On a failed build
    // the engine restores the last good registry entry before notifying the crew.
    if ((BL.characters.get(name).digest ?? null) !== digest) {
      BL.characterLive.hosted(next ? entryFor(next,digest) : who,next,digest);
      if (BL.characters.get(name).baked !== next) return false;
    }
    look = nextLook;
    lookDirty = true;
    return true;
  }

  // A host supplies its own trusted item via the same primary slot as the Keep.
  // A visiting player's JSON cannot select permissions, item code or attack logic.
  const weapon = cave.weapon;
  let parkedJet = false, parkedPower = false;
  function restAbilities() {
    if (cave.legDirection || cave.legForm) BL.appleLegs.set(cave,false);
    if (cave.traits.power) {
      cave.powered = false;
      BL.characterPower.rest(cave);
    }
    cave.twirlUntil = -Infinity;
  }
  function petVisibility() {
    BL.petPresence.apply(cave,null,null,!policy.pets || look.away);
  }
  function enter(rules = {pets:true,weapons:"visitor"}) {
    const allowed = rules.weapons === "visitor", tool = rules.weapons === "local" && rules.primary;
    if (rules.weapons === "local" && !tool?.geometry) throw new Error("Land primary is missing");
    const flight = rules.jetpack !== false, abilities = rules.abilities !== false;
    const previous = policy;
    if (policy && policy.weapons === rules.weapons && policy.pets === rules.pets && policy.primary === rules.primary &&
        policy.jetpack === flight && policy.abilities === abilities) return;
    actions?.api.cancel();
    if (!policy || policy.weapons !== rules.weapons || policy.primary !== rules.primary) {
      cancel();
      if (cave.placeClub) crew.setClub(cave,null);
      if (weapon.parked) crew.unparkWeapons(cave);
      if (!allowed) {
        crew.parkWeapons(cave);
        if (tool) {
          crew.setClub(cave,tool);
          crew.configureWeapon(cave,1);
        }
      }
    }
    policy = { pets: rules.pets===true, weapons: rules.weapons, primary: rules.primary, jetpack:flight, abilities };
    // A peaceful land can unpark equipment in its duelChanged callback.
    if (allowed && duelAttack && previous?.weapons!=="visitor") setDuel(duelAttack);
    petVisibility();
    shared.fx.smokeFree = !abilities;
    if (!flight && previous?.jetpack !== false) {
      parkedJet = !!cave.jet;
      crew.removeJetpack(cave);
    } else if (flight && previous?.jetpack === false && parkedJet && cave.jetpackOwned) {
      crew.wearJetpack(cave,cave.jetpackGeometry,cave.jetpackFlameGeometry);
    }
    if (!abilities && previous?.abilities !== false) {
      parkedPower = !!cave.powered;
      restAbilities();
    } else if (abilities && previous?.abilities === false) {
      if (BL.crew.stretches(cave) && BL.crew.longLegs) BL.appleLegs.set(cave,true);
      if (cave.traits.power && parkedPower) cave.powered = true;
    }
    pilot.refreshCombat();
    pilot.showAct();
  }
  enter(rules);
  function attack(pressed) {
    if (!weapon.primaryOwned && !weapon.secondaryOwned) return false;
    return pilot.weaponAction(pressed ? "weapon-attack-down" : "weapon-attack-up");
  }
  function cancel() {
    if (keySwing) endKeySwing(true);
    hud.finishWeapon?.(true);
    pilot.weaponAction("weapon-attack-cancel");
    crew.releaseSwing(cave,true);
    pendingStrike = -1;
  }
  function endKeySwing(cancelled) {
    keySwing=false;
    pilot.weaponAction(cancelled ? "weapon-primary-cancel" : "weapon-primary-up");
  }
  function shortcut(e) {
    if (paused || e.defaultPrevented || e.altKey || e.metaKey || e.ctrlKey || BL.controls.uiKey(e)) return false;
    const matches = BL.controls.matches;
    if (e.repeat && !matches(e,"attack") && !matches(e,"swapWeapon") && !matches(e,"weapon")) return false;
    if (matches(e,"escape")) { if (keySwing) endKeySwing(true); actions?.api.cancel(); pilot.escape(); }
    else if (matches(e,"resetView")) pilot.resetCamera();
    else if (matches(e,"view")) pilot.modeAction("mode-toggle");
    else if (matches(e,"weapon")) pilot.weaponMode(Number(e.key));
    else if (BL.crew.signatureMatch(e,cave)) signature();
    else if (hasAbility && matches(e,"actor")) actions.api.use();
    else if (matches(e,"jetpack")) toggleJetpack();
    else if (matches(e,"twirl") && policy.abilities) crew.twirl();
    else if (matches(e,"swapWeapon")) pilot.weaponAction("weapon-toggle");
    else if (matches(e,"attack")) {
      if (!weapon.primaryEquipped) pilot.weaponAction("weapon-fire");
      else if (!e.repeat && !keySwing && !weapon.meleeHeld) keySwing=pilot.weaponAction("weapon-primary-down") && (weapon.meleeHeld || weapon.comboPressed);
    }
    else return false;
    return true;
  }
  window.addEventListener("keydown",e=>{ if (shortcut(e)) e.preventDefault(); });
  window.addEventListener("keyup",e=>{ if (keySwing && BL.controls.matches(e,"attack")) endKeySwing(false); });
  window.addEventListener("blur",()=>{ if (keySwing) endKeySwing(true); });
  BL.gamepad.setContext("foot");
  // The hub's actor slot is free in a land. Reapply on controller family changes.
  function bindBumper() {
    if (hasAbility) BL.gamepad.bind("actor",["lb"]);
    else if (BL.gamepad.bindings("actor").length) BL.gamepad.bind("actor",[]);
  }
  const forgetPad = BL.gamepad.subscribe(change => {
    if (change==="device") bindBumper();
  });
  bindBumper();
  function bindActions(spec,context=player) {
    if (actions || listeners.signal.aborted) throw new Error("Bind land actions once per visitor");
    actions=landActions(player,canvas,spec,context,()=>paused);
    hasAbility=!!spec.ability;
    if (hasAbility) bindBumper();
    return actions.api;
  }
  let time=0, lastBody=data;
  const pose = new THREE.Group();
  const display = drawPlayer(root,pose,cave);
  let room;
  // A duel borrows island ammunition only for the duration of this match.
  function setDuel(attack) {
    if (attack && !loan && policy.weapons==="visitor") {
      const loaded=cave.weapon.ammo, spares=cave.weapon.spareAmmo.slice();
      if (crew.fillAmmo(cave)) loan={loaded,spares};
    } else if (!attack && loan) {
      // A land may have switched to a peaceful area while the match ended.
      const parked=cave.weapon.parked;
      if (parked) {
        parked.ammo=loan.loaded;
        parked.spareAmmo=loan.spares;
      } else crew.setAmmo(cave,loan.loaded,loan.spares);
      loan=null;
    }
    duelAttack=attack;
  }
  function receiveRoom(message,send) {
    if (!room && message.op==="room" && message.status==="joined")
      room=roomPlayers({root,pose,cave,camera,crew,fx,display,remoteLooks,water,send});
    room?.receive(message,policy);
  }
  const state = { speed:0, time:0, fitted:true, swimming:false };
  function fitAppearance() {
    state.fitted = dressVisitor(cave,look);
    petVisibility();
    if (!policy.abilities) restAbilities();
    display.clear();
    lastBody = cave.traits.baked;
    lookDirty = false;
  }
  fitAppearance();
  function step(dt, guide = null, afterMove = null) {
    time += dt;
    BL.gamepad.poll();
    if (lookDirty && cave.traits.baked===BL.characters.get(name).baked) fitAppearance();
    pilot.readInput(dt);
    const driving=actions?.drive(dt);
    if (!driving && !paused && guide && !pilot.controls.moving()) {
      const dx = guide.x - cave.root.position.x, dz = guide.z - cave.root.position.z;
      const length = Math.hypot(dx,dz);
      if (length>0.01) crew.steer(dx/length,dz/length,0,1);
    }
    const x = cave.root.position.x, z = cave.root.position.z;
    crew.update(dt,time);
    if (lastBody !== cave.traits.baked) fitAppearance();
    if (water) state.swimming=water.pose(cave,time);
    shared.fx.update(dt);
    pilot.update(dt);
    BL.pilot.settle(camera);
    room?.step(dt,time,policy);
    display.sync();
    state.speed = dt ? Math.hypot(cave.root.position.x-x,cave.root.position.z-z)/dt : 0;
    state.time = time;
    // A land reacting to an impact needs the position reached on this step.
    afterMove?.(dt);
    actions?.tick(dt);
    // Resolve range after movement. The animation timer also starts during wind-up.
    if (pendingStrike>=0) {
      const charge=pendingStrike;
      pendingStrike=-1;
      if (weapon.primaryOwned) onStrike(charge);
    }
  }
  function pause(on) {
    if (on) {
      actions?.api.cancel();
      cancel();
      input.suspend();
    } else {
      input.resume();
      if (paused) BL.gamepad.requireNeutral();
    }
    paused = on;
    BL.gamepad.hold(on);
    pilot.setActive(!on);
    display.sync(on);
  }
  function resize(w,h) { renderer.size.width = w; renderer.size.height = h; }
  function applyCamera(target) {
    target.position.copy(camera.position);
    target.up.copy(camera.up || up);
    target.lookAt(camera.target.x,camera.target.y,camera.target.z);
    target.aspect = renderer.size.width/renderer.size.height;
    target.fov = camera.fov*180/Math.PI;
    target.near = camera.near;
    target.far = camera.far;
    // OBL blends perspective and orthographic projection in combat.
    BL.math.mat4.perspective(target.projectionMatrix.elements,camera.fov,target.aspect,
      camera.near,camera.far,camera.orthoMix,camera.orthoHeight);
    target.projectionMatrixInverse.copy(target.projectionMatrix).invert();
  }
  function dispose() {
    setDuel(null);
    actions?.dispose();
    cancel();
    BL.gamepad.hold(true);
    forgetPad();
    pilot.dispose();
    room?.dispose();
    crew.dispose();
    input.dispose();
    listeners.abort();
    shared.fx.clearParticles();
    display.dispose();
  }
  const player={ pose, camera, pilot, crew, cave, state, bindActions, get actions(){return actions?.api;},
    receiveRoom, setDuel, remote:id=>room?.body(id) || null,
    attach:display.attach, handle:name, get version() { return cave.traits.baked?.body || reader.BODY; },
    get isDefault() { return !cave.traits.baked; },
    get companion() { return !cave.pet || cave.petAway ? "none" : cave.pet.python ? "python-ground-v1" : (look.pet || look.equipment.wardrobe?.pet)?.species || "pet"; },
    get signatureKey() { return BL.crew.signatureOf(cave) ? BL.crew.signatureKey(cave) : null; },
    get signatureLabel() { return policy.abilities ? BL.crew.SIGNATURES[BL.crew.signatureOf(cave)] : null; },
    get appearance() { return currentAppearance(look); },
    get hatSize() { return hat.size(cave); },
    get hat() { return hat.selection(cave); },
    get petChoice() { return structuredClone(look.pet || look.equipment.wardrobe?.pet); },
    get movements() { return look.movements ? structuredClone(look.movements) : null; },
    signature, revise, updateAppearance, enter, attack, cancel, shortcut, pause, step, resize, applyCamera, dispose };
  return player;
}
