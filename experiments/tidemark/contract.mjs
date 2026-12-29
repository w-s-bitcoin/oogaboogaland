// Contract: play the same inputs through the engine scripts directly and through the Three adapter.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { modules } from "../player-sdk/assemble.mjs";
import { createOogaSDK } from "../../untracked/tidemark/ooga-three-1.mjs";
import THREE from "../../untracked/tidemark/three.cjs";

const bundled = readFileSync(new URL("../../src/characters-baked/w-s-bitcoin.json", import.meta.url));
const input = process.argv[2] ? readFileSync(process.argv[2]) : bundled;
const noop = () => {};
function element() {
  return Object.assign(new EventTarget(), {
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
  const code = k===" " ? "Space" : k==="Shift" ? "ShiftLeft" : "Key"+k.toUpperCase();
  target.dispatchEvent(Object.assign(new Event(down ? "keydown" : "keyup",{cancelable:true}),{code,key:k}));
}
async function reference() {
  const win = host(), BL = win.BL = {};
  Object.assign(globalThis,{window:win,document:win.document,location:{search:"?debug=1"}});
  const name = JSON.parse(input).character.handle;
  const roster = [{name}];
  BL.contributors = {roster,activeRoster:roster,traitsFor:n=>BL.characters.traitsFor(n),ageLabel:()=>"",stateFor:()=>"working"};
  for (const name of modules) await import("../../src/js/"+name+".js");
  BL.characters.add(BL.characterBaked.entry(JSON.parse(input)));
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
  const ctx = {root,input:inputControl,hud,game:{},world:{level:0},playerName:name,weaponsEnabled:true,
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
let samples = 0;
{
  const win = host(), sdk = createOogaSDK(THREE,win);
  const opts = options();
  opts.canvas.setPointerCapture = noop;
  const rig = sdk.open(input,opts);
  rig.enter(visitor);
  scene.add(rig.pose);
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
  drag("mouse",120,-40);
  send("w",true); frames(20); send("Shift",true); frames(18);
  send(" ",true); frames(3); send(" ",false);
  assert.ok(rig.cave.hop>0,"Space jumps");
  send("Shift",false); send("w",false); frames(60);
  send("q",true); frames(17); send("q",false); frames(25);
  for (const p of [native.pilot,rig.pilot]) p.enterClose();
  frames(70);
  assert.equal(rig.pilot.view,"first-person");
  assert.ok(rig.cave.parts.head.cameraHidden);
  drag("touch",-85,25);
  rig.enter(closed);
  assert.equal(rig.pilot.view,"first-person");
  rig.enter(visitor);
  for (const p of [native.pilot,rig.pilot]) p.exitClose();
  frames(80);
  assert.equal(rig.pilot.view,"orbit");
  for (const p of [native.pilot,rig.pilot]) p.hooks.onZoom(1.15);
  frames(20);
  rig.dispose();
  native.dispose();
  assert.equal(scene.children.length,0);
}
console.log(samples+" frames matched OBL's pilot and crew");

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
  key(win,"w",true); step(8); key(win,"w",false);
  rig.enter(closed); step(5);
  assert.ok(!cave.pet.drive && !cave.pet.node.visible);
  tap("p"); rig.shortcut({key:"1"}); rig.shortcut({key:"v"}); step();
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
  assert.equal(cave.traits.baked.geometries[changed.nodes[changed.parts.head].geometry].colors,mesh.colors);
  assert.equal(cave.root,root);
  assert.deepEqual(cave.root.position,at);
  assert.equal(pilot.view,"first-person");
  assert.ok(!cave.pet.node.visible && !w.secondaryOwned);
  if (visit) {
    assert.equal(cave.parts.club.geometry,mallet.geometry);
    assert.ok(w.primaryEquipped);
    rig.attack(true); step(62); rig.attack(false); step(30);
    assert.equal(strikes,1);
  } else {
    assert.ok(!w.primaryOwned && !cave.parts.club.visible && !cave.parts.gun.visible);
    assert.equal(strikes,0);
  }
  rig.enter({pets:true,weapons:"none"}); step(3);
  assert.ok(cave.pet.node.visible && !w.primaryOwned && !w.secondaryOwned);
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
console.log("Python movement, land rules, local weapon, revision ordering, live replacement and remount passed");
