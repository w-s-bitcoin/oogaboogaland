// Contract: play the same inputs through the engine scripts directly and through the Three adapter.
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { localAdmissions } from "./travel-server.mjs";
import { validLandPose } from "../../worker/src/land-wire.js";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getEventListeners, once } from "node:events";
import { runInNewContext, runInThisContext } from "node:vm";
import { fileURLToPath } from "node:url";
import { loadThree } from "../player-sdk/runtime.mjs";
import { installLands, readLand, validateLand } from "../player-sdk/release.mjs";
import { landHandler, landOrigin, localSites } from "../player-sdk/land-server.mjs";
import { assemble, modules } from "../player-sdk/assemble.mjs";
import { createBodyVersions, characterVersions } from "../player-sdk/character-versions.mjs";
import { adapterFile, checkVersion, defaultThree, sdkVersion, primaryCombat, selectCombat } from "../player-sdk/versions.mjs";

const args=process.argv.slice(2), version=checkVersion(args.find(s=>s.startsWith("--three="))?.slice(8) ?? defaultThree);
const adapter=args.includes("--candidate") ? "../../untracked/land-rollouts/candidate/" : "../../untracked/breakwater/";
const combat=selectCombat(Number(args.find(s=>s.startsWith("--combat="))?.slice(9) ?? primaryCombat));
const {oogaSDKVersion,oogaPrimaryCombat,createOogaSDK,attachOogaGame,watchOoga,oogaView,adoptOogaView}=await import(adapter+adapterFile(combat));
assert.equal(oogaSDKVersion,sdkVersion);
assert.equal(oogaPrimaryCombat,combat);
// Regenerate from the verified archive, even if an older build left three.cjs here.
loadThree(fileURLToPath(new URL("../../untracked/breakwater/",import.meta.url)),version);
const {default:THREE}=await import("../../untracked/breakwater/three.cjs");
assert.equal(THREE.REVISION,version.split(".")[1]);
assert.equal(typeof THREE.WebGLRenderer,"function");
assert.throws(()=>createOogaSDK({REVISION:"999"}),/Unsupported Three/);
console.log("Three.js",version,"primary combat",combat);
const bundled = readFileSync(new URL("../../src/characters-baked/w-s-bitcoin.json", import.meta.url));
const character=args.find(s=>!s.startsWith("--"));
const input = character ? readFileSync(character) : bundled;
// Contract: the fixture authorizes one exact release and publication per visit.
{
  const body=JSON.parse(input), revision=createHash("sha256").update(JSON.stringify(body)).digest("hex");
  const coast={id:"coast",origin:"http://coast.localhost:8161",file:"coast.html",path:"/x/coast"};
  const port={id:"harbor",origin:"http://harbor.localhost:8161",file:"port.html",slug:"port",path:"/x/port"};
  const verifier=randomBytes(32).toString("base64url");
  const challenge=createHash("sha256").update(verifier).digest("base64url");
  let time=0;
  const admit=localAdmissions([coast,port],body,()=>time);
  const request=dest=>admit("request",{revision,challenge,...dest});
  const exchange=(dest,code)=>admit("exchange",{verifier,code,...dest});
  assert.equal(request({...coast,revision:"old"}),null);
  assert.equal(request({...coast,file:port.file}),null);
  assert.equal(request({...coast,origin:port.origin}),null);
  assert.equal(request({...coast,path:port.path}),null);
  const {code}=request(coast);
  assert.equal(exchange(port,code),null);
  assert.equal(exchange({...coast,verifier:randomBytes(32).toString("base64url")},code),null);
  const arrival=exchange(coast,code);
  assert.equal(arrival.handle,body.character.handle);
  assert.equal(arrival.revision,revision);
  assert.equal(exchange(coast,code),null);
  assert.equal(exchange(coast,request(coast).code).subject,arrival.subject);
  assert.notEqual(exchange(port,request(port).code).subject,arrival.subject);
  const late=request(coast);
  time+=30000;
  assert.equal(exchange(coast,late.code),null);
}
console.log("Local travel, release binding, proof, single use, expiry and separate land IDs passed");
const noop = () => {};
function element() {
  return Object.assign(new EventTarget(), {
    setPointerCapture:noop, releasePointerCapture:noop, hasPointerCapture:()=>true,
    classList:{ remove:noop, add:noop, toggle:noop, contains:()=>false }, dataset:{}, lastElementChild:{},
    style:{ setProperty:noop, removeProperty:noop }, setAttribute:noop, toggleAttribute:noop, removeAttribute:noop,
    getBoundingClientRect:()=>({x:0,y:0,width:1280,height:720,left:0,top:0}), closest:()=>null,
    contains:()=>false, blur:noop, focus:noop, querySelector:()=>null, tagName:"DIV"
  });
}
function host() {
  const body = element();
  const document = Object.assign(element(), {
    body, activeElement:body, getElementById:id=>["carry-cursor","weapon-reticle","pet-note"].includes(id) ? element() : null,
    querySelector:()=>null, querySelectorAll:()=>[]
  });
  return Object.assign(element(), { document, matchMedia:()=>({matches:false}), clearTimeout, setTimeout });
}
const groundAt = () => 0, walkable = () => true;
const options = () => ({canvas:element(),jump:element(),width:1280,height:720,spawn:{x:0,z:5},groundAt,walkable});
const visitor = {pets:true,weapons:"visitor"}, closed = {pets:false,weapons:"none"};
function key(target,k,down) {
  const code = k===" " ? "Space" : k==="Shift" ? "ShiftLeft" : k.length>1 ? k : /[0-9]/.test(k) ? "Digit"+k : "Key"+k.toUpperCase();
  target.dispatchEvent(Object.assign(new Event(down ? "keydown" : "keyup",{cancelable:true}),{code,key:k}));
}
async function reference() {
  const win = host(), BL = win.BL = {};
  Object.assign(globalThis,{BL,window:win,document:win.document,location:{search:"?debug=1"}});
  const name = JSON.parse(input).character.handle;
  const roster = [{name}];
  BL.net = {subscribe:noop};
  BL.contributors = {roster,activeRoster:roster,traitsFor:n=>BL.characters.traitsFor(n),ageLabel:()=>"",stateFor:()=>"working"};
  for (const name of modules) await import("../../src/js/"+name+".js?native");
  const data = JSON.parse(input);
  BL.characters.add(BL.characterBaked.entry(data,await BL.characterBaked.sha256(JSON.stringify(data))));
  const canvas = element(), root = BL.scene.createNode(), camera = BL.scene.createCamera({fov:48,near:0.5,far:900});
  const renderer = {size:{width:1280,height:720}}, hooks = {};
  const hud = BL.hud = {el:{act:element()}, hint:noop, toast:noop, setRosterRow:noop, setMode:noop, setAct:noop,
    setWeapon:noop, setMagazine:noop, setJetpack:noop, fadeDetachedName:noop, placeMic:noop, tooltip:{hide:noop}};
  const inputControl = BL.interact.create({canvas,renderer,camera,hooks});
  // Flat, unobstructed ground and the hub's spawn settings, with no SDK code in this path.
  const pilot = BL.pilot.create({
    carry:true,renderer,canvas,camera,hud,presets:{start:{yaw:0,pitch:0.42,dist:9,target:{x:0,y:0.9,z:5}}},
    landing:"start", pitch:[0.2,1.25],dist:[3.5,64],birdsEyeMin:21,clampTarget:noop,
    clampCamera(p,mix,clearance) { camera.near = mix>0.5 ? 0.1 : 0.5; p.y = Math.max(p.y,clearance ?? 0.5); },
    follow:{ y:0.9, min:4, max:10, pitch:[0.25,0.8], view:{pitch:0.42,dist:9} },
    close:{ eyeHeight:1.1, eyeRatio:0.95, eyeForward:0.16, pitch:[-1.35,1.35], trailingDist:6,
      orbitDist:6, groundAt, maxStep:BL.pilot.WALK.step }, coarse:false
  });
  Object.assign(hooks,pilot.hooks);
  const ctx = {root,input:inputControl,hud,game:{},world:{level:0},playerName:name,weaponsEnabled:true,primaryCombo:true,
    groundAt,walkable,viewYaw:0,fx:{say:noop,burst:noop,spawnParticle:noop,damageNumber:noop,zzzAt:noop}};
  const crew = ctx.crew = BL.crew.create(ctx), cave = crew.cavemen.get(name);
  pilot.bind(ctx);
  pilot.arrive(cave);
  pilot.navigate({position:{x:0,y:0,z:5},yaw:0,pitch:0.42,dist:9});
  crew.configureWeapon(cave,1);
  let time = 0;
  return {win,cave,camera,pilot,crew,step(dt) {
    pilot.readInput(dt);
    crew.update(dt,time+=dt);
    pilot.update(dt);
    BL.pilot.settle(camera);
    BL.scene.updateWorld(root);
  },dispose() { pilot.dispose(); crew.dispose(); inputControl.dispose(); }};
}

const native = await reference(), scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(48,16/9);
const dt = 1/60;
const clip = sign => [0,1,0,-1].map(x=>[6*x,7,-6*x,4,4*x,3,2,2,sign*8,1,4,7,5,-4,5,3]);
const movements = {format:2,idleSeconds:4,idle:clip(1),walk:clip(-1),run:clip(1)};
const pets = (active,size=100) => ({format:1,active,sizes:active ? {[active]:size} : {}});
const straw = sdk => ({item:"bitcoin-bill-straw",version:sdk.hats.find(h=>h.id==="bitcoin-bill-straw").current});
// Contract: two separate SDK instances drive only their own Ooga. A cached
// pose may beat its body to the game and a look can change without new bytes.
{
  const guest={handle:"Tidewalker",github:"tidewalker"};
  const win=host(), sdk=createOogaSDK(THREE,win);
  assert.equal(sdk.version,sdkVersion);
  assert.equal(sdk.primaryCombat,combat);
  const a=sdk.open(bundled,{...options(),jetpack:true,appearance:{pets:pets("original"),movements}});
  const b=createOogaSDK(THREE,host()).open(null,{...options(),defaultOoga:guest,spawn:{x:2,z:5},appearance:{pets:pets("bearded-dragon",85)}});
  const players=[a,b].map(p=>({id:p.handle,handle:p.handle}));
  const link=(from,to,bytes)=>{
    from.receiveRoom({op:"room",status:"joined",players,self:from.handle},
      data=>{
        assert.ok(validLandPose(data));
        to.receiveRoom({op:"pose",id:from.handle,data:data.slice()});
      });
    to.receiveRoom({op:"peer",id:from.handle,bytes,appearance:from.appearance,
      digest:bytes && createHash("sha256").update(JSON.stringify(JSON.parse(bytes))).digest("hex")});
  };
  const step=n=>{ for (let i=0;i<n;i++) { a.step(dt); b.step(dt); } };
  const tap=k=>{ key(win,k,true); key(win,k,false); };
  step(2);
  link(a,b,bundled); link(b,a,null); link(a,b,bundled);
  step(30);
  const apple=b.remote(a.handle), tide=a.remote(b.handle);
  assert.ok(!a.remote(a.handle) && !b.remote(b.handle));
  assert.equal(apple.traits.name,a.handle);
  assert.equal(tide.traits.name,b.handle);
  const BL=native.win.BL;
  BL.characters.meet(guest.handle);
  const stock=BL.models.caveman(BL.characters.traitsFor(guest.handle));
  assert.ok(stock.parts.loin.studyWrap && stock.traits.stoneIdentity);
  for (const body of [tide,b.cave]) {
    assert.equal(body.traits.stoneIdentity,stock.traits.stoneIdentity);
    assert.deepEqual(body.headOpen.verts,stock.headOpen.verts);
    assert.deepEqual(body.parts.club.geometry.verts,stock.parts.club.geometry.verts);
  }
  BL.characters.unmeet(guest.handle);
  assert.ok(apple.pet.python && tide.pet.node.visible && !tide.pet.python);
  assert.ok(apple.personalPose);
  tap("p"); step(12);
  assert.ok(a.cave.pet.drive && apple.pet.remote);
  const petStart=apple.pet.z;
  key(win,"w",true); step(36); key(win,"w",false); step(36);
  assert.ok(Math.abs(apple.pet.z-petStart)>.5 && Math.abs(apple.pet.z-a.cave.pet.z)<.1);
  tap("Escape"); step(12);
  assert.ok(!apple.pet.remote);
  const before=apple.root.position.z;
  key(win,"w",true); step(45); key(win,"w",false); step(45);
  assert.ok(Math.abs(apple.root.position.z-before)>.5 && Math.abs(apple.root.position.z-a.cave.root.position.z)<.1);
  assert.ok(Math.abs(tide.root.position.x-2)<.01);
  key(win,"v",true); step(15);
  assert.ok(a.cave.weapon.meleeHeld && apple.weapon.meleeHeld);
  key(win,"v",false); step(6);
  assert.ok(!a.cave.weapon.meleeHeld && !apple.weapon.meleeHeld);
  assert.equal(a.cave.weapon.meleeStrikeTime,combat===1 ? .03 : combat===2 ? .06 : .2);
  assert.equal(apple.weapon.meleeStrikeTime,a.cave.weapon.meleeStrikeTime);
  if (combat===3) {
    const w=a.cave.weapon;
    assert.equal(w.comboStep,0);
    // An early press waits for release, even after the next cut is ready.
    key(win,"v",true); step(30);
    assert.equal(w.comboStep,0);
    key(win,"v",false); step(8);
    for (const actor of [a.cave,apple]) {
      assert.equal(actor.weapon.comboStep,1);
      assert.equal(actor.weapon.meleeStrikeTime,.22);
    }
    tap("v"); step(34);
    for (const actor of [a.cave,apple]) {
      assert.equal(actor.weapon.comboStep,2);
      assert.equal(actor.weapon.meleeStrikeTime,.55);
      assert.equal(actor.weapon.meleeCharge,1);
      assert.ok(actor.weapon.meleeTime>0);
      assert.ok(Math.abs(actor.parts.torso.poseYaw)>.1);
    }
    step(75); tap("v"); step(8);
    assert.equal(w.comboStep,0);
    tap("v"); tap("2"); step(36);
    assert.ok(!w.comboBuffer && !w.meleeHeld && !w.meleeTime);
    tap("1"); step(10);
  }
  step(30);
  tap("2"); step(18);
  assert.ok(apple.parts.gun.visible && a.cave.parts.gun.visible);
  if (combat===3) {
    // Exercise the actual trigger clock as well as the duel authority's damage rules.
    const shots=[];
    let frame=0;
    a.setDuel(input=>{ if (Array.isArray(input)) shots.push(frame); });
    a.attack(true);
    for (frame=1;frame<=150;frame++) step(1);
    a.attack(false); a.setDuel(null);
    assert.ok(shots.length>=25);
    assert.ok(Math.abs((shots[24]-shots[0])*dt-2.16)<dt);
  }
  tap("j"); step(18);
  assert.ok(apple.jet && a.cave.jet);
  b.enter({...closed,jetpack:false}); step(12);
  assert.ok(!apple.jet && !apple.parts.gun.visible && !apple.pet.node.visible);
  b.enter(visitor); step(12);
  assert.ok(apple.jet && apple.parts.gun.visible && apple.pet.node.visible);
  b.receiveRoom({op:"peer",id:a.handle,appearance:{equipment:{selection:straw(sdk)},pets:pets("crocodile")}});
  step(12);
  assert.ok(b.remote(a.handle).pet.node.visible && !b.remote(a.handle).pet.python);
  assert.ok(b.remote(a.handle).parts.head.children.length>apple.parts.head.children.length);
  b.receiveRoom({op:"room",status:"joined",self:b.handle,players:players.slice(1)});
  step(2);
  assert.equal(b.remote(a.handle),null);
  assert.ok(!apple.root.parent && !apple.pet.node.parent);
  a.dispose(); b.dispose();
  console.log("Two SDK visitors: remote motion, published bodies, gear, pets, restrictions, leave");
}
const visibleAt = (rig,world) => rig.pose.children.some(m=>m.visible && m.matrix.elements.every((n,i)=>n===world[i]));
let samples = 0;
{
  const win = host(), sdk = createOogaSDK(THREE,win);
  const opts = options();
  const rig = sdk.open(input,opts);
  rig.enter(visitor);
  scene.add(rig.pose);
  // Contract: land props inherit the final draw pose without changing it.
  const points = ["rightHand","leftHand","head","back","mouth"];
  assert.deepEqual(sdk.attachmentPoints,points);
  const props = points.map(()=>new THREE.Group());
  const remove = props.map((object,i)=>rig.attach(points[i],object));
  assert.throws(()=>rig.attach("finger",new THREE.Group()),/Unknown attachment/);
  assert.throws(()=>rig.attach("back",props[0]),/unparented/);
  assert.throws(()=>rig.attach("back",scene),/unparented/);
  const origin = new THREE.Vector3();
  function hands() {
    for (const [object,part] of [[props[0],"fingersR"],[props[1],"fingersL"]]) {
      const hand = native.cave.parts[part];
      assert.equal(object.parent.parent,rig.pose);
      assert.deepEqual(object.getWorldPosition(origin).toArray(),Array.from(hand.world.slice(12,15)),part);
    }
  }
  const send = (k,down) => { key(win,k,down); key(native.win,k,down); };
  const frames = count => {
    for (let f=0; f<count; f++) {
      native.step(dt);
      rig.step(dt);
      rig.applyCamera(camera);
      const c = native.camera;
      assert.deepEqual(camera.position.toArray(),[c.position.x,c.position.y,c.position.z]);
      assert.deepEqual(rig.camera.target,c.target);
      assert.equal(camera.fov,c.fov*180/Math.PI);
      assert.equal(camera.near,c.near);
      assert.equal(rig.pilot.view,native.pilot.view);
      assert.deepEqual(rig.cave.root.world,native.cave.root.world);
      for (const part of ["head","armR","legL","club"]) {
        assert.deepEqual(rig.cave.parts[part].world,native.cave.parts[part].world,part);
      }
      assert.equal(rig.cave.parts.head.cameraHidden,native.cave.parts.head.cameraHidden);
      samples++;
    }
  };
  // Regression: a null camera up vector broke picking on pointerdown, before the pilot saw a drag.
  const drag = (pointerType,dx,dy) => {
    const pointer = (type,clientX,clientY) => opts.canvas.dispatchEvent(Object.assign(new Event(type,{cancelable:true}), {
      pointerType, pointerId:1, isPrimary:true, clientX, clientY, button:0, buttons:type==="pointerup" ? 0 : 1
    }));
    pointer("pointerdown",300,320);
    pointer("pointermove",300+dx,320+dy);
    pointer("pointerup",300+dx,320+dy);
    native.pilot.hooks.onOrbit(dx,dy);
    frames(15);
  };
  frames(45);
  hands();
  for (const o of props) assert.ok(o.parent.visible && o.parent.matrix.elements.every(Number.isFinite));
  drag("mouse",120,-40);
  send("w",true); frames(20); send("Shift",true); frames(18);
  send(" ",true); frames(3); send(" ",false);
  assert.ok(rig.cave.hop>0,"Space jumps");
  frames(14); send(" ",true); frames(2); send(" ",false);
  assert.equal(rig.cave.jumps,2,"Space again double jumps");
  send("Shift",false); send("w",false); frames(90);
  for (const k of ["a","s","d","ArrowUp","ArrowLeft","ArrowRight","ArrowDown","q","e","r","f"]) {
    send(k,true); frames(17); send(k,false); frames(6);
  }
  frames(25);
  for (const p of [native.pilot,rig.pilot]) p.enterClose();
  frames(70);
  assert.equal(rig.pilot.view,"first-person");
  assert.ok(rig.cave.parts.head.cameraHidden);
  for (const o of props.slice(2)) assert.equal(o.parent.visible,false,"close view hides head and pack");
  drag("touch",-85,25);
  rig.enter(closed);
  assert.equal(rig.pilot.view,"first-person");
  rig.enter(visitor);
  for (const p of [native.pilot,rig.pilot]) p.exitClose();
  frames(80);
  assert.equal(rig.pilot.view,"orbit");
  for (const o of props) assert.equal(o.parent.visible,true);
  for (const p of [native.pilot,rig.pilot]) p.hooks.onZoom(1.15);
  frames(20);
  // Contract: compare the *drawn* head with OBL, including personal poses. The
  // unposed root and head above still have to agree outside the renderer.
  const BL = native.win.BL;
  BL.characterLive.movements = () => movements;
  const hat = straw(sdk);
  assert.ok(BL.characterEquipment.apply(native.cave,hat,113));
  assert.ok(rig.updateAppearance({movements,equipment:{selection:hat,size:113}},1));
  const compareDraw = BL.scene.withDrawPoses(root=>{
    BL.scene.updateWorld(root);
    assert.ok(root.drawPose?.active);
    const head = native.cave.parts.head;
    assert.notDeepEqual(head.world,rig.cave.parts.head.world);
    assert.ok(visibleAt(rig,head.world),"personal head pose rendered");
    assert.ok(head.children.some(n=>n.visible && visibleAt(rig,n.world)),"head attachment rendered");
    hands();
    for (const [object,part] of [[props[2],head],[props[3],native.cave.parts.torso],[props[4],head]]) {
      const local=object.getWorldPosition(origin).applyMatrix4(new THREE.Matrix4().fromArray(part.world).invert());
      assert.ok(Math.abs(local.x)<1e-5 && local.y>0);
      if (object===props[2]) assert.ok(Math.abs(local.z)<1e-5);
      if (object===props[3]) assert.ok(local.z<0);
      if (object===props[4]) assert.ok(local.z>0);
    }
  });
  for (const mode of ["idle","walk","run"]) {
    if (mode!=="idle") send(mode==="walk" ? "w" : "Shift",true);
    frames(24);
    compareDraw(native.cave.root);
    assert.ok(!native.cave.personalPose.active && !rig.cave.personalPose.active);
  }
  assert.deepEqual(rig.hat,hat);
  assert.equal(rig.hatSize,113);
  send("Shift",false); send("w",false);
  BL.characterLive.movements = () => undefined;
  const other = new THREE.Group();
  other.position.set(1,2,3);
  const detach = rig.attach("leftHand",other);
  assert.equal(props[1].parent,null);
  remove[1]();
  assert.equal(other.parent.parent,rig.pose,"stale release must not remove a replacement");
  assert.deepEqual(other.position.toArray(),[1,2,3]);
  detach(); detach();
  assert.equal(other.parent,null);
  rig.dispose();
  for (const o of props) assert.equal(o.parent,null);
  assert.throws(()=>rig.attach("back",other),/left/);
  native.dispose();
  assert.equal(scene.children.length,0);
}
console.log(samples+" frames matched OBL's pilot and crew");

// Contract: the local pile uses a bounded shell and the same footprint
// when seen from the water or right beside the practice supplies.
{
  const sdk=createOogaSDK(THREE,host());
  assert.throws(()=>sdk.bananaPile(-1),/Invalid banana pile level/);
  const pile=sdk.bananaPile(100000), eye=new THREE.PerspectiveCamera();
  assert.equal(pile.level,100000);
  const fruit=pile.object.children.find(m=>m.isInstancedMesh);
  assert.ok(fruit.count>1000 && fruit.count<pile.level);
  scene.add(pile.object);
  pile.object.position.set(-35,8,-45);
  const near=fruit.geometry;
  eye.position.copy(pile.object.position);
  pile.update(eye);
  assert.equal(fruit.geometry,near);
  eye.position.z+=100;
  pile.update(eye);
  assert.notEqual(fruit.geometry,near);
  assert.ok(pile.radius>3 && pile.core.scale.x<=pile.radius);
  pile.dispose();
  assert.equal(pile.object.parent,null);
  console.log("OBL pile at",pile.level,"bananas with",fruit.count,"instanced tiles passed");
}

// Contract: deep water carries the visitor, dry land gives the arms back
// to the crew and each entry produces one splash, even on a moving surface.
{
  let level=-Infinity, entries=0;
  const rig=createOogaSDK(THREE,host()).open(input,{...options(),waterAt:()=>level,
    onSplash(x,z,power) {
      assert.ok(Number.isFinite(x+z) && power>0);
      entries++;
    }});
  const {cave,state}=rig, arm=cave.parts.armL.rotation;
  const advance=n=>{ for(let i=0;i<n;i++) rig.step(dt); };
  advance(5);
  assert.ok(!state.swimming);
  level=.1;
  advance(10);
  assert.equal(entries,0,"shallow water is walkable");
  level=2;
  advance(60);
  const feet=cave.root.position.y-cave.baseY, stroke=arm.z;
  assert.ok(state.swimming && feet>0 && feet<level && stroke>.8);
  advance(27);
  assert.notEqual(arm.z,stroke);
  assert.equal(entries,1);
  level=-Infinity;
  advance(90);
  assert.ok(!state.swimming && Math.abs(arm.z)<.8);
  level=2;
  advance(60);
  assert.equal(entries,2);
  rig.dispose();
}
console.log("Shallows, Mempool swimming, shore recovery and re-entry passed");

// Contract: python motion survives corners and remounts. The land may park the pet, the
// visitor's weapons, both or neither. Revisions can arrive during any of those states.
for (let visit=0; visit<2; visit++) {
  const win = host(), sdk = createOogaSDK(THREE,win);
  assert.throws(()=>sdk.inspect(Buffer.from("{}")));
  assert.throws(()=>sdk.inspect(new Uint8Array(sdk.maxBytes+1)));
  let strikes = 0;
  const rig = sdk.open(input,{...options(),onStrike:()=>strikes++});
  const {cave,pilot} = rig, w = cave.weapon;
  const step = (n=1) => { for (let i=0; i<n; i++) rig.step(dt); };
  const tap = k => { key(win,k,true); key(win,k,false); };
  scene.add(rig.pose);
  rig.enter(visitor);
  step(45);
  assert.equal(rig.companion,"python-ground-v1");
  const snake = cave.pet.node, head = snake.children.at(-1), tail = snake.children.find(n=>n.visible);
  let low = Infinity, high = -Infinity, sawTongue = false, hidTongue = false;
  key(win,"w",true);
  for (let i=0; i<260; i++) {
    if (i===60) { key(win,"w",false); key(win,"d",true); }
    if (i===108) key(win,"d",false);
    step();
    if (i>=15 && i<60) {
      low = Math.min(low,head.world[12]);
      high = Math.max(high,head.world[12]);
    }
    if (i===78) {
      assert.ok(head.world[12]-tail.world[12]>1 && tail.world[14]>head.world[14],"tail follows the previous heading");
      assert.ok(head.world[13]<0.2,"low while moving");
    }
    if (head.children[0].visible) sawTongue = true;
    else hidTongue = true;
  }
  assert.ok(sawTongue && hidTongue && high-low>0.2,"python tongue and lateral wave");
  assert.ok(head.world[13]>0.35,"raises its head at rest");
  tap("p"); step(5);
  assert.ok(cave.pet.drive);
  // Rule: active pet control can cross a boundary even when other equipment changes.
  if (visit) pilot.enterClose();
  const drive = cave.pet.drive, petView = pilot.view;
  rig.enter({pets:true,weapons:"none"});
  key(win,"w",true); step(8); key(win,"w",false);
  assert.equal(cave.pet.drive,drive);
  assert.equal(pilot.view,petView);
  rig.enter(closed); step(5);
  assert.ok(!cave.pet.drive && !cave.pet.node.visible);
  tap("p"); tap("1"); tap("v"); step();
  assert.ok(!w.primaryOwned && !w.secondaryOwned && !cave.pet.drive && !cave.pet.node.visible);
  assert.ok(!cave.parts.club.visible && !cave.parts.gun.visible);
  assert.equal(rig.attack(true),false);
  const parked = w.parked;
  const mallet = sdk.primary(({box})=>({geometry:box({w:0.1,h:0.6,d:0.1,color:"#dda631"}),rest:{x:0,y:0,z:0}}));
  const local = {pets:false,weapons:"local",primary:mallet};
  assert.throws(()=>rig.enter({weapons:"local"}));
  if (visit) rig.enter(local);
  pilot.enterClose(); step(70);
  const original = cave.traits.baked, root = cave.root, at = {...root.position};
  const carried = new THREE.Group();
  rig.attach("leftHand",carried);
  const checkGrip = () => {
    assert.equal(carried.parent.parent,rig.pose);
    assert.deepEqual(carried.getWorldPosition(new THREE.Vector3()).toArray(),Array.from(cave.parts.fingersL.world.slice(12,15)));
    assert.ok(Math.abs(carried.getWorldScale(new THREE.Vector3()).x-1)<1e-5,"held item keeps its size");
  };
  const changed = JSON.parse(bundled);
  const mesh = changed.geometries[changed.nodes[changed.parts.head].geometry];
  const colors = Buffer.from(mesh.colors,"base64");
  colors[0] ^= 127;
  mesh.colors = colors.toString("base64");
  const encode = o => Buffer.from(JSON.stringify(o));
  const other = {...changed,character:{...changed.character,handle:"OtherOoga"}};
  assert.equal(sdk.inspect(encode(other)),"OtherOoga");
  assert.equal(await rig.revise(encode(other),2),false);
  assert.equal(await rig.revise(Buffer.from("{}"),2),false);
  const wrongOwner = {...changed,character:{...changed.character,github:"GuestShape"}};
  assert.equal(await rig.revise(encode(wrongOwner),1),false);
  assert.equal(await rig.revise(encode(changed),1,"0".repeat(64)),false);
  const digest = await window.BL.characterBaked.sha256(JSON.stringify(changed));
  assert.equal(await rig.revise(encode(changed),2,digest),true);
  assert.equal(await rig.revise(input,1),false);
  assert.equal(await rig.revise(input,2),false);
  step(3);
  assert.notEqual(cave.traits.baked,original);
  checkGrip();
  assert.equal(cave.traits.baked.geometries[changed.nodes[changed.parts.head].geometry].colors,mesh.colors);
  assert.equal(cave.root,root);
  assert.deepEqual(cave.root.position,at);
  assert.equal(pilot.view,"first-person");
  assert.ok(!cave.pet.node.visible && !w.secondaryOwned);
  if (visit) {
    assert.equal(cave.parts.club.geometry,mallet.geometry);
    assert.ok(w.primaryEquipped);
    rig.attack(true); step(12);
    assert.equal(strikes,0,"a held swing is still winding up");
    rig.cancel(); step(30);
    assert.equal(strikes,0,"cancelling a swing cannot hit");
    rig.attack(true); step(62);
    assert.equal(strikes,0);
    rig.attack(false); step(30);
    assert.equal(strikes,1);
  } else {
    assert.ok(!w.primaryOwned && !cave.parts.club.visible && !cave.parts.gun.visible);
    assert.equal(strikes,0);
  }
  rig.enter({pets:true,weapons:"none"}); step(3);
  assert.ok(cave.pet.node.visible && !cave.pet.drive && !w.primaryOwned && !w.secondaryOwned);
  rig.enter({pets:false,weapons:"visitor"}); step(3);
  assert.ok(!cave.pet.node.visible && w.primaryOwned && w.secondaryOwned);
  rig.enter(visitor); step(3);
  assert.ok(cave.pet.node.visible && w.primaryEquipped && !w.parked && !cave.placeClub);
  assert.equal(w.ammo,parked.ammo);
  assert.deepEqual(w.spareAmmo,parked.spareAmmo);
  assert.notEqual(cave.parts.club.geometry,mallet.geometry);
  key(win,"w",true); step(3);
  const z = root.position.z;
  assert.ok(await rig.revise(input,3)); step(3);
  assert.notEqual(root.position.z,z,"new look does not interrupt held movement");
  key(win,"w",false);
  assert.equal(pilot.view,"first-person");
  // A new body with a different set of parts takes the crew's full rebuild path.
  const BL = window.BL;
  const guest = {handle:"GuestShape",joined:1,lastCommit:1,look:{build:"slim",hair:"#20375c",skin:"#dc8e5e",fur:"#119591",height:1.15}};
  if (!BL.characters.get(guest.handle)) BL.characters.add(guest);
  const model = BL.models.caveman(BL.characters.traitsFor(guest.handle));
  const body = BL.characterBaked.bake(model.template,null,guest,{});
  body.character.handle = rig.handle;
  rig.enter(visit ? local : closed);
  const xBefore = root.position.x, zBefore = root.position.z;
  assert.equal(await rig.revise(encode(body),4),true);
  step(2);
  assert.equal(cave.pet,null);
  checkGrip();
  assert.equal(cave.root,root);
  assert.equal(root.position.x,xBefore);
  assert.equal(root.position.z,zBefore);
  assert.equal(pilot.view,"first-person");
  assert.equal(w.primaryOwned,!!visit);
  assert.equal(w.secondaryOwned,false);
  if (visit) assert.equal(cave.parts.club.geometry,mallet.geometry);
  assert.ok(await rig.revise(input,5));
  step(2);
  assert.ok(cave.pet && !cave.pet.node.visible);
  checkGrip();
  if (visit) assert.equal(cave.parts.club.geometry,mallet.geometry);
  rig.enter(visitor);
  step(2);
  assert.equal(rig.companion,"python-ground-v1");
  assert.ok(cave.pet.node.visible && w.primaryEquipped && w.secondaryOwned);
  const older = rig.revise(encode(changed),6), latest = rig.revise(input,7);
  assert.deepEqual(await Promise.all([older,latest]),[false,true]);
  const late = rig.revise(encode(changed),8);
  rig.dispose();
  assert.equal(await late,false);
  assert.equal(scene.children.length,0);
}
console.log("Attachment points, python movement, land rules, local weapon, live replacement and remount passed");

// Regression: the host must forward actual input to the same pilot before the next frame.
// Model connected hardware and pointer capture here so failures are reproducible without a controller.
{
  const win=host(), opts=options(), {canvas,jump}=opts, doc=win.document, stick=element();
  stick.firstElementChild=element();
  const get=doc.getElementById;
  doc.getElementById=id=>id==="joy-move" ? stick : get(id);
  doc.exitPointerLock=()=>{ doc.pointerLockElement=null; doc.dispatchEvent(new Event("pointerlockchange")); };
  canvas.requestPointerLock=()=>{ doc.pointerLockElement=canvas; doc.dispatchEvent(new Event("pointerlockchange")); };
  const pad={id:"Xbox",index:0,mapping:"standard",connected:true,buttons:Array.from({length:18},()=>({pressed:false,value:0})),axes:[0,0,0,0]};
  win.navigator={getGamepads:()=>[pad]};
  win.KeyboardEvent=class extends Event {
    constructor(type,{bubbles,cancelable,...fields}) { super(type,{bubbles,cancelable}); Object.assign(this,fields); }
  };
  let actorKeys=0;
  doc.body.dispatchEvent=e=>{
    if (e.key==="t") actorKeys++;
    return win.dispatchEvent(e);
  };
  let near=false, rounds=0, segments=0, absorb=false, aimed=0;
  const reloadPolicy={near:()=>near,available:()=>true,consume:(_,n)=>{ rounds+=n; }};
  const rig=createOogaSDK(THREE,win).open(input,{...opts,jetpack:true,spare:true,reloadPolicy,
    aimSurface() { aimed++; },
    absorbProjectile(x,y,z,end) {
      if (end.x===x && end.y===y && end.z===z) return false;
      segments++;
      return absorb;
    }
  });
  const {cave,pilot}=rig, w=cave.weapon, position=cave.root.position;
  const step=(n=1)=>{ for(let i=0;i<n;i++) rig.step(dt); };
  const tap=k=>{ key(win,k,true); key(win,k,false); };
  function press(i,n=1) {
    const button=pad.buttons[i];
    button.pressed=true; button.value=1; step(n);
    button.pressed=false; button.value=0; step();
  }
  function pointer(target,type,x,y,id=1,button=0,kind="touch",buttons=type==="down" ? (button===2 ? 2 : 1) : 0) {
    target.dispatchEvent(Object.assign(new Event("pointer"+type,{cancelable:true}),{
      pointerId:id,pointerType:kind,isPrimary:id===1,clientX:x,clientY:y,button,buttons
    }));
  }
  step(30);
  // The hub's actor key and bumper must never switch the visitor or forward a synthetic T.
  tap("t"); press(4);
  rig.enter({...visitor,abilities:false});
  pad.id="DualSense"; press(4); tap("t");
  assert.equal(actorKeys,0);
  assert.equal(pilot.player,cave);
  rig.enter(visitor);
  const start=position.z;
  pointer(stick,"down",640,10); step(12); pointer(stick,"cancel",640,10); step(8);
  assert.ok(position.z<start && !pilot.controls.moving(),"stick moves and releases on cancellation");
  pointer(jump,"down",100,200); step(2); pointer(jump,"up",100,200);
  assert.ok(cave.hop>0,"on-screen jump");
  step(80);
  const beforeChord=position.z;
  pointer(canvas,"down",635,333,1,0,"mouse");
  pointer(canvas,"move",635,333,1,2,"mouse",3); step(10);
  pointer(canvas,"up",635,333,1,0,"mouse"); step(8);
  assert.ok(position.z<beforeChord && !pilot.controls.moving(),"mouse chord walks");
  const far=pilot.viewState().distance;
  pointer(canvas,"down",420,360); pointer(canvas,"down",860,360,2);
  pointer(canvas,"move",1040,360,2); pointer(canvas,"up",1040,360,2); pointer(canvas,"up",420,360);
  step(50);
  assert.ok(pilot.viewState().distance<far,"pinch to zoom");
  const wheel=deltaY=>canvas.dispatchEvent(Object.assign(new Event("wheel",{cancelable:true}),{deltaY,deltaMode:0,clientX:640,clientY:360}));
  wheel(-1200); step(75);
  assert.equal(pilot.view,"first-person");
  wheel(1200); step(75);
  assert.notEqual(pilot.view,"first-person");
  tap("0"); step(55);
  tap("p"); step(5); assert.ok(cave.pet.drive);
  tap("Escape"); step(5); assert.ok(!cave.pet.drive);
  tap("b"); step(90); assert.ok(cave.legForm,"apple signature");
  tap("j"); step(); assert.ok(cave.jet);
  key(win," ",true); step(25); key(win," ",false);
  assert.ok(cave.jetFuel<1 && position.y>0,"jetpack burns fuel and lifts the player");
  rig.enter({...visitor,jetpack:false}); step(80);
  tap("j"); step(); assert.ok(!cave.jet && cave.legForm);
  rig.enter({...visitor,abilities:false}); step();
  tap("b"); step(50); assert.ok(cave.jet && !cave.legForm);
  rig.enter({...closed,abilities:false,jetpack:false}); step();
  tap("j"); tap("b"); tap("p"); tap("2"); step();
  assert.ok(!cave.jet && !cave.legForm && !cave.pet.drive && !w.secondaryOwned);
  const changed=JSON.parse(input);
  // A published update with the explicit current shell can choose its signature key.
  changed.character.look.shell = cave.traits.shell;
  changed.character.look.signatureKey="u";
  assert.ok(await rig.revise(Buffer.from(JSON.stringify(changed)),1)); step(3);
  assert.ok(!cave.jet && !cave.legForm);
  rig.enter(visitor); step(3);
  assert.ok(cave.jet && cave.legForm && w.primaryEquipped);
  assert.equal(rig.signatureKey,"u");
  tap("u"); tap("j"); step(90); assert.ok(!cave.jet && !cave.legForm);
  key(win,"v",true); step(12); assert.ok(w.meleeHeld);
  key(win,"v",false); step(); assert.ok(!w.meleeHeld && w.meleeTime>0);
  step(45);
  tap("g"); step(45); assert.ok(w.equipped);
  const full=w.ammo;
  tap("v"); step(45); assert.ok(w.ammo<full);
  assert.ok(segments>full-w.ammo,"missed rounds keep flying");
  tap("r"); step(80); assert.equal(w.ammo,full);
  tap("x"); step(50); assert.ok(w.aiming && doc.pointerLockElement===canvas);
  const yaw=pilot.viewState().relYaw, facing=cave.root.rotation.y;
  win.dispatchEvent(Object.assign(new Event("mousemove"),{movementX:110,movementY:10}));
  step(12); assert.ok(yaw!==pilot.viewState().relYaw || facing!==cave.root.rotation.y);
  const side=pilot.viewState().side;
  for (const type of ["keydown","keyup"]) win.dispatchEvent(new win.KeyboardEvent(type,{key:"Shift",code:"ShiftRight",location:2}));
  step(30);
  assert.equal(pilot.viewState().side,-side,"right Shift swaps shoulder");
  const wide=rig.camera.fov;
  pointer(canvas,"down",635,333,1,2,"mouse"); step(40);
  assert.ok(rig.camera.fov<wide,"hold right mouse to aim");
  const beforeAim=aimed;
  segments=0;
  absorb=true;
  pointer(canvas,"down",635,333,1,0,"mouse",3); step(15);
  pointer(canvas,"up",635,333,1,0,"mouse",2);
  pointer(canvas,"up",635,333,1,2,"mouse"); step(40);
  assert.ok(w.ammo<full && !w.triggerHeld,"release trigger");
  assert.ok(aimed>beforeAim,"shots use the land's aim surface");
  assert.equal(segments,full-w.ammo,"a land can stop each round on its first contact");
  absorb=false;
  tap("f"); step(); assert.ok(w.bashTime>0);
  step(60); tap("Tab"); step(); assert.ok(!doc.pointerLockElement);
  tap("x"); step(40);
  tap("v"); step(40);
  near=true; key(win," ",true); step(1); key(win," ",false);
  for (let i=0;i<360 && (w.reloading || w.reloadHandoff);i++) step();
  assert.equal(w.spareAmmo[0],full,"pile refills spare after loaded magazine");
  assert.ok(rounds>0 && w.ammo===full,"Space reloads by the pile");
  near=false; tap("1"); step(30); assert.ok(w.primaryEquipped);
  tap("2"); step(30); assert.ok(w.equipped);
  const at=position.z;
  pad.axes[1]=-1; step(12); pad.axes[1]=0; step(5);
  assert.notEqual(position.z,at,"gamepad stick");
  press(0); assert.ok(cave.hop>0); step(80);
  press(12); assert.ok(cave.jet); press(12); assert.ok(!cave.jet);
  press(14); step(30); assert.ok(w.primaryEquipped);
  press(15); step(30); assert.ok(w.equipped);
  press(7,10); step(30); assert.ok(w.ammo<full);
  press(3); step(30); assert.ok(w.primaryEquipped);
  press(8); step(20); assert.ok(w.aiming);
  const heading=cave.root.rotation.y;
  pad.axes[2]=.7; step(15); pad.axes[2]=0; step(10);
  assert.notEqual(cave.root.rotation.y,heading,"right stick aims");
  press(3); step(35); assert.ok(w.equipped);
  press(1); assert.ok(w.bashTime>0); step(45);
  press(2); step(80); assert.equal(w.ammo,full);
  const fov=rig.camera.fov;
  pad.buttons[6].value=1; step(35);
  assert.ok(rig.camera.fov<fov,"left trigger aims");
  pad.buttons[6].value=0; step(30);
  press(8); step(20); assert.ok(!w.aiming);
  rig.pause(true); tap("j"); tap("u"); press(12); rig.pause(false); step(50);
  assert.ok(!cave.jet && !cave.legForm,"gate cannot equip or activate");
  // Opting into a land action reuses the vacant bumper on each device.
  let uses=0;
  rig.bindActions({ability:{button:element(),label:"Glow",duration:.1,cooldown:.3,
    start(){uses++;}}});
  press(4,10);
  assert.equal(uses,1);
  step(20);
  pad.id="Xbox"; step(5); press(4);
  assert.equal(uses,2);
  assert.equal(pilot.player,cave);
  rig.dispose();
}
console.log("Touch, wheel, keyboard, captured aim, simulated gamepad, ammunition, jetpack and signature rules passed");

// Rule: a local sprint must use native movement, stop at the land's wall,
// and never steal a pet's input or a held interaction.
{
  const win=host(), opts=options(), button=element(), prompt=element();
  const rig=createOogaSDK(THREE,win).open(input,{...opts,rules:{...closed,pets:true,abilities:false},
    walkable:(a,b,x,z)=>z>2});
  const ends=[], releases=[];
  let starts=0, near=true, uses=0;
  const press=k=>{key(win,k,true);key(win,k,false);};
  const skill={button,label:"Charge",duration:1.05,cooldown:1.55,
    dash:{speed:12.5,turn:3,acceleration:10},start(){starts++;},end(_,why){ends.push(why);}};
  assert.throws(()=>rig.bindActions({ability:{...skill,duration:NaN}}),/Invalid land ability/);
  const actions=rig.bindActions({ability:skill,action:{button:prompt,label:()=>near?"Ring":"",
    run(){uses++;},release(_,aborted){releases.push(aborted);}}});
  const step=n=>{ for(let i=0;i<n;i++) rig.step(1/60); actions.refresh(); };
  step(2);
  key(opts.canvas,"Enter",true);
  assert.equal(actions.use(),false);
  key(win,"Enter",false);
  assert.deepEqual(releases,[false]);
  const pointer=(type,id)=>prompt.dispatchEvent(Object.assign(new Event(type,{cancelable:true}),
    {isPrimary:true,pointerId:id,button:0}));
  pointer("pointerdown",3); pointer("pointercancel",4); pointer("lostpointercapture",3); pointer("pointerup",3);
  assert.deepEqual(releases,[false,true]);
  near=false;
  assert.equal(actions.interact(),false);
  near=true;
  assert.equal(uses,2);
  press("t"); press("t"); step(12);
  assert.ok(actions.active && rig.state.speed>9 && !actions.interact());
  assert.equal(starts,1);
  step(22);
  assert.deepEqual(ends,["blocked"]);
  assert.ok(rig.cave.root.position.z>2 && rig.cave.root.position.z<2.3);
  assert.ok(!actions.use() && actions.cooldown>0);
  step(60);
  key(win,"s",true); step(5); key(win,"s",false);
  button.dispatchEvent(new Event("click"));
  key(win,"d",true); step(15); key(win,"d",false);
  assert.ok(rig.cave.root.position.x>0,"steered with pilot input");
  step(48);
  assert.equal(ends.at(-1),"complete");
  assert.ok(!actions.active && !actions.use());
  step(30);
  rig.pause(true);
  assert.ok(!actions.use() && !actions.interact());
  rig.pause(false);
  assert.ok(actions.use());
  win.dispatchEvent(new Event("blur"));
  assert.equal(ends.at(-1),"cancelled");
  step(94);
  rig.pilot.beginPet(true);
  assert.ok(rig.cave.pet.drive && !actions.use() && !actions.interact());
  press("Escape"); step(2);
  assert.ok(!rig.cave.pet.drive,"Escape returns input to the Ooga");
  assert.ok(actions.use());
  rig.dispose();
  assert.ok(!actions.active && !actions.use() && !actions.interact());
  assert.equal(getEventListeners(button,"click").length,0);
  assert.equal(getEventListeners(prompt,"pointerdown").length,0);
}
console.log("Land actions, charge, steering, collision, cooldown, held interactions and cleanup passed");

// Regression: a change to a pre-profile bake invalidates the archived fit, even under the same handle.
{
  const old=JSON.parse(bundled);
  const open=data=>createOogaSDK(THREE,host()).open(Buffer.from(JSON.stringify(data)),options());
  const known=open(old);
  assert.equal(known.signatureKey,"b");
  known.dispose();
  old.character.look.eyeGlow=0.3;
  const edited=open(old);
  assert.equal(edited.cave.traits.shell,undefined);
  assert.equal(edited.signatureKey,null);
  edited.dispose();
}

// Rule: a signature comes from the validated character, with effects rendered by the host.
for (const power of [true,false]) {
  const BL=window.BL, win=host();
  const actor={handle:power ? "PowerGuest" : "MaskGuest",joined:1,lastCommit:1,
    look:power ? {power:1.4,signatureKey:"k"} : {gasMask:true,signatureKey:"c"}};
  BL.characters.add(actor);
  const model=BL.models.caveman(BL.characters.traitsFor(actor.handle));
  const bytes=Buffer.from(JSON.stringify(BL.characterBaked.bake(model.template,null,actor,{})));
  const rig=createOogaSDK(THREE,win).open(bytes,options());
  const step=n=>{ for (let i=0;i<n;i++) rig.step(dt); };
  step(2);
  assert.equal(rig.signatureKey,actor.look.signatureKey);
  key(win,rig.signatureKey,true); key(win,rig.signatureKey,false);
  step(power ? 48 : 240);
  const active=()=>rig.pose.children.some(mesh=>mesh.isInstancedMesh && mesh.visible && mesh.count>1);
  assert.ok(active(),actor.handle+" effect");
  if (power) assert.ok(rig.cave.powered);
  else assert.equal(rig.cave.signatureCount,1);
  rig.enter({...visitor,abilities:false}); step(2);
  assert.ok(!rig.cave.powered && !active());
  rig.enter(visitor); step(135);
  if (power) assert.ok(rig.cave.powered && rig.cave.parts.head.scale.x>1);
  rig.dispose();
}
console.log("Power and mask signatures and their effect batches passed");


// Rule: pet and equipment updates are independent of body changes, even when a
// land temporarily declines companions. The original animal keeps its own rig.
{
  const win=host(), sdk=createOogaSDK(THREE,win);
  const equipment = {selection:straw(sdk),size:110,wardrobe:null};
  const collection=pets("crocodile",125);
  collection.sizes.original=130;
  const rig=sdk.open(input,{...options(),appearance:{equipment,pets:collection}});
  const step=()=>{ for(let i=0;i<8;i++) rig.step(dt); };
  step();
  assert.equal(rig.companion,"crocodile");
  assert.ok(rig.state.fitted && rig.cave.pet.node.visible && !rig.cave.pet.python);
  assert.deepEqual(rig.appearance.pets,pets("crocodile",125));
  const scale=rig.cave.pet.node.scale.x;
  key(win,"w",true);
  assert.ok(rig.updateAppearance({pets:pets("crocodile")},1));
  step();
  assert.ok(Math.abs(rig.cave.pet.node.scale.x*1.25-scale)<1e-6);
  rig.enter(closed);
  assert.ok(rig.updateAppearance({pets:pets("bearded-dragon",90)},2));
  step();
  assert.equal(rig.companion,"none");
  assert.ok(!rig.cave.pet.node.visible);
  rig.enter(visitor); step();
  assert.ok(rig.cave.pet.node.visible && rig.state.speed>0);
  assert.equal(rig.companion,"bearded-dragon");
  assert.equal(rig.updateAppearance({equipment:{selection:{item:"fake",version:null}}},3),false);
  assert.equal(rig.updateAppearance({pets:pets("crocodile",900)},3),false);
  assert.equal(rig.updateAppearance({movements:{format:2}},3),false);
  assert.equal(rig.updateAppearance({pets:null},1),false);
  assert.equal(rig.companion,"bearded-dragon");
  assert.ok(rig.updateAppearance({pets:pets(null)},3));
  step();
  assert.equal(rig.cave.pet,null);
  assert.ok(await rig.revise(input,4,undefined,{pets:pets("original"),movements}));
  step();
  assert.equal(rig.companion,"python-ground-v1");
  assert.deepEqual(rig.hat,equipment.selection);
  assert.ok(rig.cave.personalPose);
  const changed=JSON.parse(input);
  changed.character.look.eyeGlow=0.3;
  assert.ok(await rig.revise(Buffer.from(JSON.stringify(changed)),5,undefined,{pets:pets("crocodile")}));
  step();
  assert.equal(rig.companion,"crocodile");
  assert.deepEqual(rig.hat,equipment.selection);
  assert.ok(rig.updateAppearance({away:true,equipment:{selection:{item:"none",version:null}}},6));
  step();
  assert.equal(rig.companion,"none");
  assert.equal(rig.hat.item,"none");
  key(win,"w",false);
  let sequence=6;
  for (const row of sdk.hats) for (const version of row.versions) {
    const selection={item:row.id,version};
    assert.ok(rig.updateAppearance({equipment:{selection,size:80}},++sequence));
    step();
    assert.ok(rig.state.fitted,row.label);
    assert.deepEqual(rig.hat,selection);
    assert.equal(rig.hatSize,window.BL.equipmentHats.minimumSize(rig.handle,row.id,version));
  }
  console.log((sequence-6)+" pinned hat fits matched the island catalog");
  rig.dispose();
}

// Contract: Studio refitting and native aura particles on a reproducible stock body.
{
  // This authored test design belongs only to the contract. Real visitors
  // without publications use the island sculpt, including Tidewalker.
  const BL=native.win.BL, fixture={handle:"WardrobeFixture",joined:1,lastCommit:1,
    look:{pixieDust:true,build:"slim",hair:"#20375c",skin:"#dc8e5e",fur:"#119591",height:1.15}};
  fixture.source=createHash("sha256").update(JSON.stringify(fixture)).digest("hex");
  BL.characters.add(fixture);
  const model=BL.models.caveman(BL.characters.traitsFor(fixture.handle));
  const guest=Buffer.from(JSON.stringify(BL.characterBaked.bake(model.template,null,fixture,{})));
  const create=runInThisContext("(()=>{"+assemble(fixture,combat)+"\nreturn createOogaSDK;})()");
  const sdk=create(THREE,host());
  const rig=sdk.open(guest,options());
  rig.step(dt);
  const torso=rig.cave.parts.torso.geometry;
  const shirt=sdk.items("shirt")[1], outfit={shirt:{item:shirt.id,version:shirt.version}};
  const equipment={selection:straw(sdk),size:105,wardrobe:outfit};
  const book=sdk.parseOutfits(JSON.stringify({format:1,outfits:[{name:"Test",...equipment}]}));
  assert.deepEqual(book[0].wardrobe,outfit);
  assert.ok(rig.updateAppearance({equipment,outfit},1));
  for (let i=0;i<100;i++) rig.step(dt);
  assert.ok(rig.state.fitted);
  assert.notEqual(rig.cave.parts.torso.geometry,torso,"published shirt fitted");
  assert.ok(rig.cave.aura && rig.pose.children.some(m=>m.visible && m.geometry.getAttribute("finish").array[0]>0.8),"dust");
  const saved=rig.appearance;
  assert.ok(rig.updateAppearance({equipment:{},outfit:null},2));
  rig.step(dt);
  assert.equal(rig.cave.parts.torso.geometry,torso);
  assert.equal(rig.hat,null);
  rig.dispose();
}
console.log("Personal clips, pinned hats, Studio outfits, auras and companion changes passed");

// Contract: named effect nodes use the native aura timing, including the
// translucent curtains and the fold as the player leaves the ground.
{
  const BL=window.BL, win=host(), actor={handle:"AuraGuest",joined:1,lastCommit:1,look:{}};
  BL.characters.add(actor);
  const {template}=BL.models.caveman(BL.characters.traitsFor(actor.handle));
  const detail=BL.models.box({w:.05,h:.1,d:.05,color:"#ffcc44",offset:{y:.05}});
  const add = (parent,geometry=detail)=>{
    const n=BL.scene.createNode({geometry});
    BL.scene.addChild(parent,n);
    return n;
  };
  const parts=template.parts;
  parts.torch=[add(parts.club)];
  parts.gills=[add(parts.head),add(parts.head)];
  parts.sigil=add(template.root,BL.models.box({w:.8,h:.01,d:.8,color:"#ffcc44"}));
  parts.sigil.position.y=.01-template.root.position.y;
  parts.sigilVeil=[add(parts.sigil)];
  const body=BL.characterBaked.bake(template,null,actor,{});
  const rig=createOogaSDK(THREE,win).open(Buffer.from(JSON.stringify(body)),options());
  const {torch,gills,sigil,sigilVeil}=rig.cave.parts;
  for (let i=0;i<35;i++) rig.step(dt);
  assert.ok(sigil.visible && sigil.rotation.y>0 && torch[0].scale.y!==1);
  assert.ok(gills.some(g=>g.rotation.y || g.rotation.z));
  assert.ok(rig.pose.children.some(m=>m.visible && m.material.transparent && m.material.opacity===sigilVeil[0].smokeOpacity));
  assert.ok(rig.pose.children.some(m=>m.visible && m.material.userData.glow?.value===torch[0].glow));
  key(win," ",true); rig.step(dt); key(win," ",false);
  for (let i=0;i<22;i++) rig.step(dt);
  assert.ok(!sigil.visible);
  for (let i=0;i<80;i++) rig.step(dt);
  assert.ok(sigil.visible);
  rig.dispose();
}
console.log("Flames, gills, ground sigils, veil opacity and landing passed");

// Rule: the same shelf must produce the same body in every land. A future
// registry here only exercises selection. Neither renderer advertises it.
{
  const old={body:"hero-1"}, mid={body:"hero-2"}, next={body:"hero-3"};
  const previous=new Map([[old.body,old],[mid.body,mid]]);
  const registry=createBodyVersions([
    {id:old.body,upgrade:r=>({body:mid.body,from:r})},
    {id:mid.body,upgrade:r=>({body:next.body,from:r})},
    {id:next.body,upgrade:null}
  ]);
  const land={bodies:{oldest:old.body,newest:mid.body}};
  const choose=(current,bodies=land.bodies)=>registry.resolve({current,previous},{bodies});
  assert.equal(choose(old).revision,old);
  assert.equal(choose({body:"hero-10"}).revision,mid);
  assert.equal(choose(next,{...land.bodies,newer:"default"}).kind,"default");
  assert.equal(choose(next,{oldest:old.body,newest:old.body}).revision,old);
  assert.equal(choose(old,{oldest:mid.body,newest:next.body}).revision.from.from,old);
  assert.equal(choose(old,{oldest:mid.body,newest:next.body,older:"default"}).kind,"default");
  const gap=createBodyVersions([{id:old.body,upgrade:null},{id:mid.body,upgrade:null}]);
  assert.equal(gap.resolve({current:old},{bodies:{oldest:mid.body,newest:mid.body}}).kind,"default");
  assert.equal(registry.resolve({current:next,previous,withdrawn:true},land).kind,"withdrawn");
  assert.equal(characterVersions.resolve({current:mid}).kind,"default");
  assert.equal(characterVersions.resolve({}).reason,"missing");
  assert.equal(characterVersions.resolve({current:{body:"hero-01"}}).reason,"invalid");
}

// Contract: carry the host's current selection and camera into a fresh land.
// A notification about the same look, a private field or a different visitor
// changes nothing. Withdrawal stops all subscriptions, including account changes.
{
  const sdk=createOogaSDK(THREE,host()), baked=JSON.parse(input);
  const row={handle:baked.character.handle,github:baked.character.github,baked,digest:BL.lifehash.hash(JSON.stringify(baked))};
  const listeners=new Set(), subscribe=fn=>{ listeners.add(fn); return ()=>listeners.delete(fn); };
  const accounts=new Set();
  const emit=()=>{ for (const fn of listeners) fn(row.handle); };
  const record={selection:straw(sdk),size:110,wardrobe:null,revision:5,declined:"private"};
  const source={
    characterBaked:BL.characterBaked,lifehash:BL.lifehash,
    net:{state:{me:{id:1}},subscribe(fn){ accounts.add(fn); return ()=>accounts.delete(fn); }},
    characters:{get:()=>row},characterWardrobe:BL.characterWardrobe,
    equipment:{state:{loaded:false,record},subscribe},
    characterLive:{subscribe,movements:()=>movements,pet:()=>({item:"custom",species:"crocodile",size:125})}
  };
  let packet, withdrawn=false;
  const stop=watchOoga(source,row.handle,p=>{packet=p;},()=>{withdrawn=true;});
  assert.equal(packet,undefined);
  source.equipment.state.loaded=true;
  emit();
  assert.equal(packet.sequence,1);
  assert.deepEqual(packet.appearance.equipment,{selection:record.selection,size:110,wardrobe:null});
  assert.deepEqual(packet.appearance.pets,pets("crocodile",125));
  const first=packet;
  const spec={...options(),appearance:packet.appearance,expectedDigest:packet.digest};
  assert.throws(()=>sdk.open(packet.bytes,{...spec,expectedDigest:"wrong"}),/digest mismatch/);
  const rig=sdk.open(packet.bytes,spec);
  rig.step(dt);
  assert.equal(rig.companion,"crocodile");
  assert.deepEqual(rig.hat,record.selection);
  assert.ok(rig.cave.personalPose);
  record.revision++;
  emit();
  assert.equal(packet.sequence,1);
  record.selection=null;
  record.trip=1;
  emit();
  assert.equal(packet.sequence,2);
  assert.equal(packet.bytes,undefined);
  assert.ok(rig.updateAppearance(packet.appearance,packet.sequence));
  rig.step(dt);
  assert.equal(rig.hat,null);
  assert.ok(rig.cave.petAway);
  rig.pilot.enterClose();
  rig.step(dt);
  const view=oogaView(rig.pilot);
  assert.equal(view.view,"first-person");
  const frame=host(), origin="http://127.0.0.1:8159";
  frame.requestAnimationFrame=setImmediate;
  frame.cancelAnimationFrame=clearImmediate;
  const elements=new Map(), get=frame.document.getElementById;
  for (const id of ["land-root","ooga-actions","ooga-action","ooga-ability","ooga-view","jump"]) elements.set(id,element());
  frame.document.getElementById=id=>elements.get(id) || get(id);
  const root=elements.get("land-root"), button=elements.get("ooga-action");
  let port, other, disposed=false, paused=false, releases=0, size, calls=0;
  const renderer={setSize(w,h){ size=[w,h]; },dispose(){ releases++; }};
  frame.location={origin:"http://coast.localhost:8161"};
  elements.set("ooga-parent",{content:origin});
  frame.origin="null";
  frame.parent={postMessage(protocol,target,[channel]) {
    assert.equal(protocol,"ooga.land.1");
    assert.equal(target,origin);
    port=channel;
  }};
  const pack=new THREE.Group(), effects=[], pulses=[];
  const duelStart=Promise.withResolvers();
  const visit=attachOogaGame(THREE,{
    ...options(),scene,camera,renderer,paused:()=>paused,
    ability:{label:"Pulse",duration:.2,end(v,reason) {
      assert.equal(disposed,false);
      assert.equal(v.position.x,v.player.cave.root.position.x);
      effects.push(reason);
    }},
    action:{label:()=>"Talk",run(){ calls++; paused=true; }},
    ready:v=>{ other=v.player; v.attach("back",pack); },
    roomPulse:({player,key,value},v)=>pulses.push([player.handle,key,value,v.room.flags]),
    duelChanged:state=>duelStart.resolve(state),
    dispose:()=>{ disposed=true; }
  },frame);
  async function send(message) {
    const reply=once(port,"message",{signal:AbortSignal.timeout(3000)});
    port.postMessage(message);
    return (await reply)[0];
  }
  try {
    const entry={view,width:1280,height:720,arrival:{id:"coast",mode:"local",subject:"local-visitor"}};
    assert.deepEqual(await send({op:"look",packet:first,entry}),{op:"applied",sequence:1});
    assert.deepEqual(visit.arrival,entry.arrival);
    assert.ok(Object.isFrozen(visit.arrival));
    assert.equal(other.pilot.view,"first-person");
    assert.equal(other.companion,"crocodile");
    assert.deepEqual(other.hat,first.appearance.equipment.selection);
    assert.equal(adoptOogaView(other.pilot,{...view,distance:NaN}),false);
    assert.deepEqual(size,[1280,720]);
    assert.equal(other.pose.parent,scene);
    assert.ok(visit.walk([{x:2,z:5}]));
    for (let i=0;i<12;i++) visit.step(dt);
    assert.ok(visit.position.x>0 && visit.velocity.x>0);
    assert.equal(pack.parent.parent,other.pose);
    assert.equal(pack.parent.visible,false);
    assert.ok(visit.actions.use() && !visit.walking);
    button.dispatchEvent(new Event("click"));
    assert.equal(calls,0);
    for (let i=0;i<15;i++) visit.step(1/60);
    button.dispatchEvent(new Event("click"));
    assert.ok(visit.paused && !visit.walking);
    assert.ok(!visit.actions.use());
    assert.equal(visit.walk([{x:1,z:1}]),false);
    assert.equal(visit.room,null);
    const firstPose=await send({op:"room",status:"joined",self:"a",slot:1,flags:1,players:[{id:"a",handle:"Visitor"},{id:"b",handle:"Tidewalker"}]});
    assert.equal(firstPose.op,"pose");
    assert.ok(validLandPose(firstPose.data));
    assert.equal(visit.room.slot,1);
    const joined=visit.room;
    assert.equal(joined.activate(0),false);
    assert.equal(joined.pulse(-1),false);
    assert.equal(joined.pulse(0,101),false);
    const actions=once(port,"message",{signal:AbortSignal.timeout(3000)});
    assert.ok(joined.activate(1));
    assert.deepEqual((await actions)[0],{op:"action",self:"a",data:{action:"activate",key:1}});
    const bell=once(port,"message",{signal:AbortSignal.timeout(3000)});
    assert.ok(joined.pulse(0,70));
    assert.deepEqual((await bell)[0],{op:"action",self:"a",data:{action:"pulse",key:0,value:70}});
    for (const id of ["a","gone","b"]) port.postMessage({op:"pulse",id,key:0,value:80});
    port.postMessage({op:"resize",width:390,height:844});
    assert.deepEqual(await send({op:"look",packet}),{op:"applied",sequence:2});
    assert.equal(visit.room.self,"a");
    const gun=other.cave.weapon;
    other.crew.setAmmo(other.cave,7,[12]);
    const ammo=[gun.ammo,...gun.spareAmmo];
    port.postMessage({op:"duel",state:{phase:"active",id:"pier",peer:"b",hp:100,opponentHP:100}});
    assert.equal(await duelStart.promise,visit.duel);
    assert.ok(gun.ammo>7);
    assert.equal(visit.duel.phase,"active");
    other.enter({pets:true,weapons:"none"});
    assert.ok(gun.parked);
    assert.ok(Object.isFrozen(visit.duel));
    assert.deepEqual(pulses,[["Tidewalker",0,80,1]]);
    assert.equal(visit.room.players[1].handle,"Tidewalker");
    assert.ok(Object.isFrozen(visit.room.players[0]));
    port.postMessage({op:"room",status:"offline",self:null,players:[]});
    assert.deepEqual(size,[390,844]);
    assert.deepEqual([root.style.width,root.style.height],["390px","844px"]);
    assert.equal(camera.aspect,390/844);
    assert.equal(other.hat,null);
    assert.ok(other.cave.petAway);
    paused=false;
    visit.step(dt);
    assert.ok(!visit.paused);
    assert.ok(visit.walk([{x:25,z:5}]));
    key(frame,"w",true); visit.step(dt); key(frame,"w",false);
    assert.ok(!visit.walking);
    // A newer publication retains the same body. An incompatible look
    // without history starts as a generated visitor and can recover in place.
    const held=other.cave.root;
    row.baked={body:"hero-2",character:baked.character};
    emit();
    assert.equal(packet.bytes,undefined);
    assert.deepEqual(packet.appearance.pets,first.appearance.pets);
    assert.deepEqual(packet.appearance.movements,first.appearance.movements);
    assert.deepEqual(await send({op:"look",packet}),{op:"applied",sequence:3});
    assert.equal(visit.room.status,"offline");
    assert.equal(visit.duel,null);
    other.enter({pets:true,weapons:"visitor"});
    assert.deepEqual([gun.ammo,...gun.spareAmmo],ammo);
    assert.equal(joined.pulse(0),false);
    assert.ok(!other.isDefault && other.cave.traits.baked);
    let rejected, choice;
    const second=watchOoga(source,row.handle,(p,c)=>{rejected=p;choice=c;},noop);
    second();
    assert.equal(choice.kind,"default");
    assert.equal(choice.reason,"newer");
    assert.equal(rejected.bytes,null);
    assert.equal(rejected.digest,undefined);
    assert.equal(rejected.appearance.movements,null);
    assert.equal(rejected.appearance.pets,null);
    const identity=rejected.defaultOoga;
    const guestSDK=createOogaSDK(THREE,host());
    const guest=guestSDK.open(null,{...options(),defaultOoga:identity});
    guest.step(dt);
    assert.ok(guest.isDefault && guest.cave.traits.stoneIdentity);
    assert.equal(guest.version,"hero-1");
    assert.equal(guest.handle,row.handle);
    const expected=guest.cave.traits;
    assert.equal(await other.revise(null,4,undefined,rejected.appearance,{...identity,github:"wrong-user"}),false);
    assert.deepEqual(await send({op:"look",packet:{...rejected,sequence:4}}),{op:"applied",sequence:4});
    visit.step(dt);
    assert.ok(other.isDefault);
    for (const k of ["skin","hair","fur","height","iris","stoneIdentity"]) assert.equal(other.cave.traits[k],expected[k]);
    assert.equal(other.cave.root,held);
    assert.equal(pack.parent.parent,other.pose);
    assert.deepEqual(await send({op:"look",packet:{...first,sequence:5}}),{op:"applied",sequence:5});
    visit.step(dt);
    assert.ok(!other.isDefault && other.cave.traits.baked);
    assert.equal(other.cave.root,held);
    assert.equal(pack.parent.parent,other.pose);
    guest.dispose();
    row.baked=baked;
    emit();
    assert.ok(visit.actions.use());
    const answer=await send({op:"leave"});
    assert.deepEqual(effects,["complete","cancelled"]);
    assert.equal(answer.op,"return");
    assert.equal(answer.view.view,"first-person");
    assert.ok(disposed);
    assert.equal(pack.parent,null);
    assert.equal(other.pose.parent,null);
    assert.ok(visit.signal.aborted);
    button.dispatchEvent(new Event("click"));
    assert.equal(calls,1);
    assert.equal(releases,1);
    assert.equal(getEventListeners(frame,"keydown").length,0);
    // An SDK-owned loop must not survive a close, even during a resize.
    let draw, drawn=0;
    frame.requestAnimationFrame=fn=>{
      if (draw && fn!==draw) return setImmediate(()=>{ draw(10); fn(10); });
      draw=fn;
      return 7;
    };
    frame.cancelAnimationFrame=id=>{ assert.equal(id,7); draw=null; };
    port.close();
    attachOogaGame(THREE,{...options(),scene,camera,renderer,
      resize(w,h){ size=[w,h]; },frame(){ drawn++; }
    },frame);
    assert.deepEqual(await send({op:"look",packet:first,entry}),{op:"applied",sequence:1});
    assert.equal(drawn,1);
    draw(15); draw(27);
    assert.equal(drawn,2);
    assert.deepEqual(await send({op:"resize",width:0,height:844}),{op:"failed"});
    assert.equal(draw,null);
    assert.equal(releases,2);
  } finally {
    frame.dispatchEvent(new Event("pagehide"));
    port.close();
  }
  source.net.state.me=null;
  for (const fn of accounts) fn();
  assert.ok(withdrawn);
  assert.equal(accounts.size,0);
  assert.equal(listeners.size,0);
  stop();
  rig.dispose();
  const shelf={}, notify=(p,c)=>{packet=p;withdrawn=false;choiceKind=c.kind;};
  let choiceKind;
  const watch=()=>watchOoga(source,row.handle,notify,()=>{withdrawn=true;},{},shelf);
  row.baked=null;
  const unwatch=watch();
  assert.equal(packet.bytes,null);
  row.baked=baked;
  row.digest="0".repeat(64);
  emit();
  assert.equal(choiceKind,"default");
  assert.equal(packet.bytes,undefined);
  row.digest=first.digest;
  emit();
  assert.equal(choiceKind,"current");
  assert.deepEqual(packet.bytes,first.bytes);
  row.baked={body:"hero-1",character:baked.character};
  emit();
  assert.equal(choiceKind,"previous");
  assert.equal(packet.bytes,undefined);
  row.baked={body:"hero-2",character:baked.character};
  emit();
  unwatch();
  watch();
  assert.equal(choiceKind,"previous");
  assert.deepEqual(packet.bytes,first.bytes);
  assert.deepEqual(packet.appearance.pets,first.appearance.pets);
  assert.deepEqual(packet.appearance.movements,first.appearance.movements);
  row.filtered=true;
  emit();
  assert.ok(withdrawn && !shelf.previous.size && !listeners.size);
  row.filtered=false;
  watch();
  assert.equal(choiceKind,"default");
  row.baked=null;
  emit();
  assert.ok(withdrawn && !listeners.size);
}
console.log("Body ranges, upgrade chains, previous and native default looks, recovery and withdrawal passed");
console.log("Game loop, guided walk, dialogue, mobile sizing, live look and return passed");

// Regression: stopping the director did not silence the chamber's looping Web Audio.
// Exercise the real host and mixer, recording gain targets without a speaker or browser.
{
  const page=host(), dialog={append:noop,showModal:noop,show:noop,close:noop}, back=element(), child={};
  const BL=page.BL={caveDirectory:{registry:{entries:[]}},characters:{get:()=>({baked:{}})},hud:{toast:noop}};
  const pilot={player:{traits:{name:"Visitor"},weapon:{}},viewState:()=>null,setActive:noop};
  const localStorage=new Map();
  let writes=0, timeout;
  localStorage.getItem=key=>localStorage.get(key);
  localStorage.setItem=(key,value)=>{ writes++; localStorage.set(key,value); };
  const rail=Object.assign(element(),{prepend:noop,getBoundingClientRect:()=>({left:574})});
  const controls={"land-visit":dialog,"land-back":back,rail,"game-menu":{hidden:true},
    "land-mic":{getAttribute:()=>"false"},
    "land-voice":Object.assign(element(),{hidden:true,hasAttribute:()=>false})};
  page.document.body.append=noop;
  const document=Object.assign(page.document,{
    getElementById:id=>controls[id] ||= element(),
    createElement:()=>({contentWindow:child,remove:noop})
  });
  const release={id:"coast",slug:"the-coast",name:"Coast",file:"coast.html"};
  class Observer { observe() {} disconnect() {} }
  const read=path=>readFileSync(new URL(path,import.meta.url),"utf8");
  const location={pathname:"/bifrost.html",search:""};
  const history={
    replaceState(state,title,path){ this.state=state; location.pathname=path; },
    pushState(state,title,path){ this.previous=location.pathname; this.replaceState(state,title,path); },
    back(){ this.replaceState({scene:"bifrost",place:null},"",this.previous); page.dispatchEvent(new Event("popstate")); }
  };
  runInNewContext([read("../../src/js/sound.js"),read("../player-sdk/land-routes.js"),read("../player-sdk/land-host.js"),
    read("shell.js"),"installOogaLands(window.BL,[release]);"].join("\n"),{
    release,AbortController,MutationObserver:Observer,ResizeObserver:Observer,
    window:page,document,location,history,localStorage,innerWidth:800,innerHeight:600,
    setTimeout:fn=>{ timeout=fn; return 1; },clearTimeout:noop,
    oogaView,adoptOogaView,watchOoga:()=>noop
  });
  BL.destinationMap={lands:()=>[{entries:BL.landHost.entries(pilot)}]};
  BL.landHost.playable();
  const enter=BL.landHost.entries(pilot)[0].visit;
  const output=()=>BL.sound.output({currentTime:0,createGain:()=>({
    gain:{setTargetAtTime(value){ this.value=value; }},connect:noop
  })}).gain;
  const hum=output();
  assert.equal(hum.value,1);
  enter();
  assert.equal(location.pathname,"/x/the-coast");
  const late=output();
  assert.deepEqual([hum.value,late.value,writes],[0,0,0]);
  BL.sound.setMaster(.4);
  assert.equal(hum.value,0);
  const port={close:noop};
  page.dispatchEvent(Object.assign(new Event("message"),{
    source:child,origin:"null",data:"ooga.land.1",ports:[port]
  }));
  port.onmessage({data:{op:"return"}});
  assert.equal(location.pathname,"/bifrost.html");
  assert.deepEqual([hum.value,late.value,writes],[.4,.4,1]);
  history.replaceState({scene:"bifrost",place:null,fromChamber:true},"","/x/the-coast");
  page.dispatchEvent(new Event("popstate"));
  assert.deepEqual([BL.landHost.away,hum.value],[true,0]);
  history.back();
  assert.deepEqual([BL.landHost.away,hum.value],[false,.4]);
  enter(); timeout();
  assert.equal(location.pathname,"/bifrost.html");
  assert.equal(hum.value,.4);
  BL.sound.setMuted(true);
  enter(); back.onclick();
  assert.deepEqual([hum.value,BL.sound.muted,writes],[0,true,2]);
  BL.sound.setMuted(false);
  assert.equal(hum.value,.4);
  // An ordinary visit stops voice. Only an approved shell may keep the
  // linked conversation, and every exit restores the chamber's audience.
  let stops=0;
  BL.voice={stats:{enabled:true},stop(){stops++;}};
  BL.net={state:{zone:"bifrost"},setZone(zone){this.state.zone=zone;}};
  enter(); back.onclick();
  assert.equal(stops,1);
  release.shell=true;
  const mixes=[];
  port.postMessage=data=>mixes.push(structuredClone(data));
  enter();
  page.dispatchEvent(Object.assign(new Event("message"),{
    source:child,origin:"null",data:"ooga.land.1",ports:[port]
  }));
  assert.deepEqual([stops,BL.net.state.zone,controls.scene.inert],[1,"none",true]);
  assert.deepEqual(mixes,[{op:"shell",volume:.4,width:574}]);
  BL.sound.setMuted(true);
  assert.equal(mixes.at(-1).volume,0);
  history.back();
  BL.sound.setMuted(false);
  assert.deepEqual([BL.net.state.zone,!!controls.scene.inert,mixes.length],["bifrost",false,2]);
  enter(); timeout();
  assert.deepEqual([stops,BL.net.state.zone,BL.landHost.away],[1,"bifrost",false]);
}
console.log("Land routes, chamber audio handoff, late sounds, timeout and saved mute passed");

// Contract: consent precedes framing. A cancelled answer cannot authorize a
// later visit and a guest has neither character data nor a subscription.
{
  const page=host(), child={}, dialog={append:noop,showModal:noop,close:noop};
  const loading=element(), title=element(), stage=element();
  let approve, cancel, frame, frames=0, watched=0, stopped=0;
  const BL=page.BL={caveDirectory:{registry:{entries:[]}},characters:{get:()=>({})},
    hud:{toast:noop},sound:{holdOutput:()=>noop}};
  const pilot={player:{traits:{name:"Visitor"},weapon:{parked:{held:2}},pet:{drive:true}},
    viewState:()=>({view:"orbit"}),setActive:noop};
  const document={
    getElementById:id=>({"land-visit":dialog,"land-loading":loading,"crossing-title":title,"crossing-stage":stage})[id] || element(),
    createElement:()=>{frames++;frame={contentWindow:child,remove:noop,focus(){ this.focused=true; }};return frame;}
  };
  const read=file=>readFileSync(new URL("../player-sdk/"+file+".js",import.meta.url),"utf8");
  const release={id:"coast",name:"Coast",origin:"http://coast.localhost:8161",file:"coast.html"};
  runInNewContext([read("land-host"),"installOogaLands(window.BL,[release],[],'',ask);"].join("\n"),{
    window:page,document,release,AbortController,innerWidth:800,innerHeight:600,
    setTimeout:noop,clearTimeout:noop,oogaView,adoptOogaView,
    landRoutes:()=>({enter:noop,closed:noop}),
    ask(bl,v,yes,no){approve=yes;cancel=no;return noop;},
    watchOoga(bl,name,send){watched++;send({sequence:1,digest:"new"});return ()=>{stopped++;};}
  });
  const enter=BL.landHost.entries(pilot)[0].visit;
  const sent=[], port={postMessage:m=>sent.push(structuredClone(m)),close:noop};
  const connect=()=>page.dispatchEvent(Object.assign(new Event("message"),{
    source:child,origin:"null",data:"ooga.land.1",ports:[port]
  }));
  enter();
  const late=approve;
  cancel();
  enter();
  late({mode:"local",revision:"old"});
  assert.equal(frames,0);
  approve({mode:"guest",id:"coast"});
  assert.equal(title.textContent,"Coast");
  assert.equal(loading.hidden,false);
  const preparing=stage.textContent;
  assert.equal(frame.src,"http://coast.localhost:8161/coast.html");
  assert.equal(frame.credentialless,true);
  assert.equal(frame.referrerPolicy,"no-referrer");
  assert.equal(frame.sandbox,"allow-scripts allow-pointer-lock");
  assert.match(frame.allow,/^autoplay; camera 'none'; microphone 'none'/);
  connect();
  assert.equal(watched,0);
  assert.notEqual(stage.textContent,preparing);
  port.onmessage({data:{op:"applied",sequence:2}});
  assert.equal(loading.hidden,false);
  assert.ok(!frame.focused);
  assert.deepEqual(sent,[{op:"look",entry:{view:{view:"orbit"},width:800,height:600,
    arrival:{mode:"guest",id:"coast"}},packet:{sequence:1,bytes:null,
    defaultOoga:{handle:"Guest",github:"guest"},appearance:{}}}]);
  cancel();
  enter();
  approve({mode:"local",revision:"old"});
  connect();
  assert.deepEqual([BL.landHost.away,sent.length,watched,stopped],[false,1,1,1]);
  // An applied frame gets focus and participates in the return handshake.
  enter();
  approve({mode:"guest",id:"coast"});
  connect();
  port.onmessage({data:{op:"applied",sequence:1}});
  assert.equal(loading.hidden,true);
  assert.ok(frame.focused);
  cancel();
  assert.deepEqual(sent.at(-1),{op:"leave"});
  port.onmessage({data:{op:"return"}});
  assert.equal(BL.landHost.away,false);
  // A managed frame may stop answering entirely. The chamber still owns
  // the return, aborts the health check and ignores an earlier visit's stop.
  let watch;
  BL.deferred={watchLand(path,signal,exit){watch={path,signal,exit};}};
  release.managed=true;
  release.file="land-coast-"+"a".repeat(64)+".html";
  const arrive=()=>{
    enter();
    approve({mode:"guest",id:"coast"});
    connect();
    port.onmessage({data:{op:"applied",sequence:1}});
    return watch;
  };
  const previous=arrive();
  assert.equal(previous.path,"/api/land-travel/health/coast/"+"a".repeat(64));
  previous.exit();
  assert.equal(previous.signal.aborted,true);
  assert.equal(BL.landHost.away,false);
  const next=arrive();
  previous.exit();
  assert.equal(BL.landHost.away,true);
  next.exit();
  assert.equal(BL.landHost.away,false);
}
console.log("Consent cancellation, guest privacy and revision change before transfer passed");

// Rule: joining is listen-only. A browser permission result may arrive
// after cancel or departure and must never reopen capture.
{
  const noop=()=>{}, events=[], elements=new Map(), window=new EventTarget();
  const getElementById=id=>{
    if (!elements.has(id)) elements.set(id,{setAttribute:noop,toggleAttribute:noop});
    return elements.get(id);
  };
  let request, closed=0, stopped=0, captures=0;
  class AudioContext {
    audioWorklet={addModule:noop};
    resume() {}
    createGain() { return {gain:{},connect:noop}; }
    createMediaStreamSource() { captures++; return {connect:noop,disconnect:noop}; }
    close() { closed++; return Promise.resolve(); }
  }
  class AudioWorkletNode {
    port={close:noop,postMessage:noop};
    connect() {}
    disconnect() {}
  }
  const wire=readFileSync(new URL("../../worker/src/land-wire.js",import.meta.url),"utf8").replaceAll("export ","");
  let changed, chatChanged;
  const chatCall={room:null,subscribe(fn){chatChanged=fn;return ()=>{chatChanged=null;};}};
  const voice={stats:{micWanted:true,muted:false,receiveLevel:1,playersLevel:1},
    subscribe(fn){changed=fn;return ()=>{changed=null;};}};
  const panel=runInNewContext(wire+"\n"+readFileSync(new URL("./voice-panel.js",import.meta.url),"utf8")+"\nlandVoicePanel",{
    document:{getElementById},window,performance,landTestTone:0,
    AudioContext,AudioWorkletNode,setInterval:noop,clearInterval:noop,
    navigator:{mediaDevices:{getUserMedia(){request=Promise.withResolvers();return request.promise;}}}
  })({characters:{},voice,chatCall},{shell:{},frame:{focus:noop}},new Map(),data=>events.push(JSON.parse(data).voice));
  const mic=getElementById("land-mic");
  panel.roster([{slot:0,listening:false}]);
  await getElementById("land-listen").onclick();
  assert.equal(request,undefined);
  assert.deepEqual(events,["listen"]);
  await mic.onclick();
  assert.equal(request,undefined,"a live OBL mic blocks nearby capture");
  voice.stats.muted=true;
  changed();
  const denied=mic.onclick();
  request.reject(new Error("Denied"));
  await denied;
  assert.equal(mic.textContent,"Turn mic on");
  const track={stop(){stopped++;}};
  const stream={getTracks:()=>[track],getAudioTracks:()=>[track]};
  const cancelled=mic.onclick();
  await mic.onclick();
  request.resolve(stream);
  await cancelled;
  assert.equal(stopped,1);
  const pending=mic.onclick();
  voice.stats.muted=false;
  changed();
  request.resolve(stream);
  await pending;
  assert.deepEqual([stopped,captures],[2,0]);
  voice.stats.muted=true;
  changed();
  const talking=mic.onclick();
  request.resolve(stream);
  await talking;
  assert.equal(mic.textContent,"Mute mic");
  chatCall.room={};
  chatChanged();
  assert.equal(stopped,3);
  chatCall.room=null;
  chatChanged();
  assert.equal(mic.textContent,"Turn mic on");
  const late=mic.onclick();
  panel.reset();
  request.resolve(stream);
  await late;
  assert.deepEqual([stopped,closed,captures,mic.onclick,changed,chatChanged],[4,1,1,null,null,null]);
  assert.deepEqual(events,["listen","talk","listen","leave"]);
  assert.equal(getEventListeners(window,"pagehide").length,0);
}
console.log("Listen-only voice, mic denial, cancellation and late permission cleanup passed");

// Contract: only one versioned local entry per ID can be installed, and a
// listing cannot supply a path, URL or additional capability to the host.
{
  const manifest={protocol:1,id:"coast",name:"Coast",description:"Take a walk",repository:"owner/coast",
    sdk:{min:sdkVersion,before:(Number(sdkVersion.split(".")[0])+1)+".0.0"},
    bodies:{oldest:"hero-1",newest:"hero-1",older:"upgrade",newer:"previous"}};
  assert.equal(validateLand(manifest).id,"coast");
  const {bodies,sdk:declared,...legacy}=manifest;
  assert.equal(validateLand(legacy).id,"coast");
  for (const invalid of [null,{},[],{...bodies,newest:"hero-2"},{...bodies,oldest:"hero-0"},
    {...bodies,older:"previous"},{...bodies,newer:"upgrade"},{...bodies,script:"local"}])
    assert.throws(()=>validateLand({...manifest,bodies:invalid}),/body range/);
  assert.equal(validateLand({...manifest,three:version}).three,version);
  const sdk={min:"1.0.0",before:"2.0.0"};
  assert.equal(validateLand({...manifest,sdk}).sdk,sdk);
  assert.equal(validateLand({...manifest,primaryCombat}).primaryCombat,primaryCombat);
  assert.throws(()=>validateLand({...manifest,primaryCombat:0}),/Invalid land.json/);
  assert.throws(()=>installLands(null,[{manifest:{...manifest,primaryCombat:999}}],""),/primary combat/);
  assert.throws(()=>installLands(null,[{manifest:{...manifest,primaryCombat:1}}],"",null,2),/primary combat/);
  for (const invalid of [null,"1.x",{}, {...sdk,min:"01.0.0"},{...sdk,before:sdk.min},{...sdk,latest:true}])
    assert.throws(()=>validateLand({...manifest,sdk:invalid}),/SDK/);
  assert.equal(validateLand({...manifest,multiplayer:true}).multiplayer,true);
  assert.equal(validateLand({...manifest,multiplayer:true,proximityVoice:true}).proximityVoice,true);
  assert.throws(()=>validateLand({...manifest,proximityVoice:true}),/Invalid land.json/);
  assert.throws(()=>validateLand({...manifest,multiplayer:true,proximityVoice:12}),/Invalid land.json/);
  assert.throws(()=>validateLand({...manifest,multiplayer:true,voice:true}),/Invalid land.json/);
  const duelArena={name:"Pier",x:[-2,2],z:[1,8],floor:0};
  assert.equal(validateLand({...manifest,multiplayer:true,duelArena}).duelArena,duelArena);
  assert.throws(()=>validateLand({...manifest,duelArena}),/Invalid land.json/);
  for (const change of [{x:[2,1]},{z:[-500,500]},{floor:Infinity},{damage:100}])
    assert.throws(()=>validateLand({...manifest,multiplayer:true,duelArena:{...duelArena,...change}}),/Invalid land.json/);
  assert.throws(()=>validateLand({...manifest,multiplayer:"yes"}),/Invalid land.json/);
  assert.throws(()=>validateLand({...manifest,rooms:true}),/Invalid land.json/);
  assert.throws(()=>validateLand({...manifest,shell:true}),/Invalid land.json/);
  assert.throws(()=>validateLand({...manifest,stream:true}),/Invalid land.json/);
  assert.throws(()=>validateLand({...manifest,gameplayBroadcast:true}),/Invalid land.json/);
  assert.throws(()=>validateLand({...manifest,multiplayer:true,gameplayBroadcast:"yes"}),/Invalid land.json/);
  assert.equal(validateLand({...manifest,multiplayer:true,gameplayBroadcast:true}).gameplayBroadcast,true);
  assert.equal(validateLand({...manifest,three:version,slug:"the-coast"}).slug,"the-coast");
  for (const slug of ["../","a/b","a--b","","A","x".repeat(49),null,["a"]])
    assert.throws(()=>validateLand({...manifest,slug}),/Invalid land.json/);
  for (const three of ["^"+version,"~"+version,"0.180.0","0.181.0","latest","*",version+"-rc.1","constructor",null,[version]])
    assert.throws(()=>validateLand({...manifest,three}),/Unsupported Three/);
  assert.throws(()=>validateLand({...manifest,three:version,url:"https://example.org"}),/Invalid land.json/);
  for (const change of [{id:"../other"},{id:"world-other"},{protocol:2},{repository:"a/b/c"},
    {url:"https://example.org"},{origin:"http://coast.localhost:8161"},{file:"other.html"},{name:""}]) {
    assert.throws(()=>validateLand({...manifest,...change}),/Invalid land.json/);
  }
  assert.throws(()=>installLands(null,[{manifest},{manifest}],""),/Duplicate land/);
  assert.throws(()=>installLands(null,[{manifest},{manifest:{...manifest,id:"second",slug:manifest.id}}],""),/Duplicate land slug/);

  // Contract: a builder package becomes one immutable file on one host.
  const dir=mkdtempSync(join(tmpdir(),"obl-land-"));
  try {
    const sites=localSites(8160);
    assert.throws(()=>landOrigin({...sites,lands:sites.chamber},"coast"),/Invalid land hosting/);
    const hosted={chamber:"https://island.test",lands:"https://lands.test"};
    assert.equal(landOrigin(hosted,"coast"),"https://coast.lands.test");
    assert.throws(()=>landOrigin({...hosted,lands:"https://*.lands.test"},"coast"),/Invalid land hosting/);
    const write=(name,value)=>writeFileSync(join(dir,name),value);
    write("land.json",JSON.stringify(manifest));
    write("body.html","<canvas></canvas>");
    write("style.css","body { margin: 0 }");
    write("game.js","throw new Error('the installer must never run this');");
    const digest=createHash("sha256").update("light").digest("hex");
    write("assets.json",JSON.stringify({"lamp.bin":digest}));
    write("lamp.bin","light");
    const releases=installLands(dir,[readLand(dir)],()=>"void 0",sites);
    assert.equal(releases[0].three,defaultThree);
    const [{origin,file}]=releases, host=new URL(origin).host;
    const load=()=>landHandler(dir,{sites,releases}), serve=load();
    assert.throws(()=>landHandler(dir,{sites,releases:[{...releases[0],three:"0.180.0"}]}),/Unsupported Three/);
    function request(headers={},url="/"+file,method="GET") {
      const res={writeHead(status,policy){this.status=status;this.policy=policy;},end(bytes){this.bytes=bytes;}};
      serve({method,url,headers:{host,"sec-fetch-dest":"iframe",...headers}},res);
      return res;
    }
    const ok=request();
    assert.equal(ok.status,200);
    assert.ok(ok.policy["Content-Security-Policy"].includes("frame-ancestors "+sites.chamber+";"));
    assert.ok(ok.bytes.includes('name="ooga-parent" content="'+sites.chamber+'"'));
    assert.equal(request({host:new URL(sites.chamber).host}).status,404);
    assert.equal(request({host:"other.localhost:8161"}).status,404);
    assert.equal(request({},"/api/me").status,404);
    assert.equal(request({},"/"+file+"?extra=1").status,404);
    assert.equal(request({"sec-fetch-dest":"document"}).status,403);
    assert.equal(request({cookie:"fixture=1"}).status,403);
    assert.equal(request({},"/"+file,"POST").status,405);
    write(file,"changed");
    assert.deepEqual(request().bytes,ok.bytes);
    assert.throws(load,/Changed release/);
    write("lamp.bin","dark");
    assert.throws(()=>readLand(dir),/Changed land asset/);
  } finally { rmSync(dir,{recursive:true}); }
}
console.log("Separate land origins, approved bytes, frame-only delivery and asset checks passed");

// Rule: only the matching reviewed builder supplies the rig-specific actions.
{
  const BL=window.BL;
  await import("../../src/js/characters.js?cast");
  await import("../../src/js/characters.gen.js?cast");
  const actor=BL.characters.get("2140data");
  const model=BL.models.caveman(BL.characters.traitsFor(actor.handle));
  const data=BL.characterBaked.bake(model.template,model.bareHead(),actor,{});
  const rig=createOogaSDK(THREE,host()).open(Buffer.from(JSON.stringify(data)),options());
  for (let i=0;i<10;i++) rig.step(dt);
  assert.ok(rig.cave.traits.nunchaku && rig.cave.traits.footRockets);
  rig.dispose();
  data.made.source="0".repeat(64);
  const unknown=createOogaSDK(THREE,host()).open(Buffer.from(JSON.stringify(data)),options());
  assert.ok(!unknown.cave.traits.nunchaku && !unknown.cave.traits.footRockets);
  unknown.dispose();
}
console.log("Reviewed rig actions survived a bake and stayed off an unmatched look");
