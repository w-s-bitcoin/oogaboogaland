// Start here. The installer supplies THREE, attachOogaGame and the shared controls.
(() => {
  "use strict";
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const renderer = new THREE.WebGLRenderer({canvas:document.getElementById("view"), antialias:true});
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;

  const beaconColor = 0xffb332;
  const objective = document.getElementById("objective");
  const company = document.getElementById("company");
  const equipment = document.getElementById("equipment");
  const keys = document.getElementById("keys"), normalKeys = keys.textContent;
  const rules = {pets:true, weapons:"none", jetpack:false, abilities:false};
  const boundary = new THREE.Group();
  const stripe = new THREE.BoxGeometry(), gold = new THREE.MeshBasicMaterial({color:0xffdf73});
  for (let i=0; i<4; i++) boundary.add(new THREE.Mesh(stripe, gold));
  boundary.visible = false;
  scene.add(boundary);
  const path = [{x:0, z:-2.5}];
  const world = new THREE.Group();
  scene.add(world);
  const materials = new Map();
  const stone = new THREE.CylinderGeometry(1, 1, 1, 10);
  const cliff = new THREE.CylinderGeometry(1, .15, 1, 10);
  const peak = new THREE.ConeGeometry(1, 1, 7);
  const gem = new THREE.OctahedronGeometry();
  const hoop = new THREE.TorusGeometry(1, .04, 6, 48);
  const sky = new THREE.SphereGeometry(1, 48, 64);
  const meadow = makeMeadow();
  const {crystal, ring, light} = makeIsland();

  // Change this interaction to give your land its own objective.
  let lit = false, landed = false, time = 0, pulse = 0;
  function setBeacon(on) {
    lit = on;
    light.intensity = on ? 28 : 0;
    crystal.material.emissive.setHex(on ? beaconColor : 0);
    objective.textContent = on ? "Beacon lit" : "Light the beacon";
  }
  function flash() {
    pulse = .6;
  }
  const near = v => Math.hypot(v.position.x, v.position.z + 4) < 2.4;
  attachOogaGame(THREE, {
    scene, camera, renderer,
    spawn: {x:0, z:5},
    rules, equipment:true,
    groundAt: () => 0,
    walkable: (x0,z0,x,z) => Math.hypot(x,z) < 10.8 && Math.hypot(x,z+4) > 1.1,
    ready(v) {
      bindPlayerSelection(v);
      if (v.arrival?.handle) {
        company.hidden = false;
        company.textContent = v.arrival.handle + " · Solo";
      }
      // A fresh sandbox can start with focus on the document until the first gesture.
      // The SDK already handles Enter on the canvas. Leave focused buttons alone.
      document.addEventListener("keydown", e => {
        if (e.target === document.body && e.key === "Enter" && !e.repeat &&
            !e.defaultPrevented && !e.altKey && !e.ctrlKey && !e.metaKey && v.actions.interact()) e.preventDefault();
      }, {signal:v.signal});
    },
    roomChanged(room, v) {
      company.hidden = false;
      if (room.status !== "joined") {
        company.textContent = v.arrival.handle + " · " + room.status;
        return;
      }
      const others = room.players.filter(p => p.id !== room.self);
      company.textContent = v.arrival.handle + " · " + (others.length === 1 ? "With " + others[0].handle :
        room.players.length + " in room");
      // Pick a spawn once. Roster updates and reconnects never teleport the player.
      if (!landed) {
        landed = true;
        const x = room.slot % 2 ? 1.3 : -1.3;
        const z = 5 - (room.slot >> 1) % 4 * 1.6;
        v.player.pilot.navigate({position:{x,y:0,z},yaw:0,keepView:true});
        v.player.step(0);
        path[0].x = x * .65;
      }
      // A shared beacon stays on until the room empties. Late arrivals see it too.
      setBeacon(!!(room.flags & 1));
    },
    roomPulse(event) {
      if (event.key === 0 && lit) flash();
    },
    // The room supplies the arena and decides every hit. Restore exploration
    // on every exit, including loss of the connection.
    duelChanged(state, v) {
      const fighting = state?.phase === "active";
      if (fighting === boundary.visible) return;
      v.stop();
      v.player.enter(fighting ? {...rules, weapons:"visitor"} : rules);
      equipment.hidden = !fighting;
      objective.hidden = boundary.visible = fighting;
      keys.textContent = fighting ? "V  Strike     ·     1 / 2  Switch weapons     ·     Stay inside the gold line" : normalKeys;
      if (fighting && state.arena) {
        const {x, z, floor} = state.arena;
        for (let i=0; i<2; i++) {
          const side = boundary.children[i], end = boundary.children[i+2];
          side.scale.set(.08,.04,z[1]-z[0]);
          side.position.set(x[i],floor+.02,(z[0]+z[1])/2);
          end.scale.set(x[1]-x[0],.04,.08);
          end.position.set((x[0]+x[1])/2,floor+.02,z[i]);
        }
      }
    },
    action: {
      label: v => boundary.visible ? "" : near(v) ? (lit ? (v.room ? "Flash beacon" : "Dim beacon") : "Light beacon") :
        v.walking ? "Stop" : "Walk to beacon",
      run(v) {
        if (!near(v)) return v.walking ? v.stop() : v.walk(path);
        v.stop();
        if (!v.room) setBeacon(!lit);
        else if (!lit) v.room.activate(0);
        else if (v.room.pulse(0)) flash();
      }
    },
    // Only the meadow is drawn on this canvas. Keep menus in the DOM.
    // Return false before drawing any private scene or loading screen.
    gameplayPublic: v => v.room?.status === "joined",
    frame(dt) {
      time += dt;
      if (pulse > 0) {
        pulse = Math.max(0, pulse - dt);
        light.intensity = lit ? 28 + pulse * 140 : 0;
        ring.scale.setScalar(1.08 + pulse * .8);
      }
      crystal.rotation.y += dt * (lit ? 2 : .6);
      crystal.position.y = 1.95 + .12 * Math.sin(time * 2);
      ring.rotation.y = .5 * Math.sin(time) + (lit ? time : 0);
      renderer.render(scene, camera);
    },
    dispose() {
      stripe.dispose();
      gold.dispose();
      scene.remove(boundary);
      for (const material of materials.values()) material.dispose();
      for (const geometry of [stone, cliff, peak, gem, hoop, sky]) geometry.dispose();
      meadow.dispose();
      scene.remove(world);
      sun.dispose();
      light.dispose();
    }
  });

  // A short tap on a visitor requests their trusted host menu. Drag still looks around.
  function bindPlayerSelection(v) {
    const canvas = renderer.domElement, options = {signal:v.signal, capture:true};
    const top = new THREE.Vector3(), foot = new THREE.Vector3();
    let tap;
    window.addEventListener("pointerdown", e => {
      tap = e.target === canvas && e.isPrimary && e.button === 0 && !boundary.visible ? e : null;
    }, options);
    window.addEventListener("pointercancel", () => { tap = null; }, options);
    window.addEventListener("pointermove", e => {
      if (tap && Math.hypot(tap.clientX-e.clientX,tap.clientY-e.clientY) > 6) tap = null;
    }, options);
    window.addEventListener("pointerup", e => {
      const start = tap;
      tap = null;
      if (start?.pointerId !== e.pointerId || Math.hypot(start.clientX-e.clientX,start.clientY-e.clientY) > 6 ||
          v.room?.status !== "joined" || boundary.visible) return;
      const rect = canvas.getBoundingClientRect();
      for (const p of v.room.players) {
        if (p.id === v.room.self) continue;
        const body = v.player.remote(p.id);
        if (!body?.root.visible) continue;
        const pos = body.root.position;
        foot.set(pos.x,pos.y-body.baseY,pos.z);
        top.copy(foot).y += body.visualHeight+.32;
        foot.project(camera);
        top.project(camera);
        if (foot.z < -1 || foot.z > 1) continue;
        const x = (1+(foot.x+top.x)/2)*rect.width/2, y = (1-top.y)*rect.height/2;
        // Projection uses +Y up. Pointer coordinates grow down the canvas.
        const height = (top.y-foot.y)*rect.height/2;
        if (Math.abs(e.clientX-rect.left-x) < Math.max(20,height*.32) &&
            e.clientY-rect.top >= y && e.clientY-rect.top <= y+height) return v.room.select(p.id);
      }
    }, options);
  }

  // Scenery below uses only local geometry. Reuse a shape and material for each color.
  function shape(geometry, color, x,y,z, width,height,depth=width) {
    if (!materials.has(color)) materials.set(color, new THREE.MeshStandardMaterial({color,flatShading:true}));
    const mesh = new THREE.Mesh(geometry, materials.get(color));
    mesh.scale.set(width,height,depth);
    mesh.position.set(x,y,z);
    mesh.castShadow = mesh.receiveShadow = true;
    world.add(mesh);
    return mesh;
  }

  function pine(x,y,z,s) {
    shape(stone,0x583938, x,y+s*.7,z, s*.14,s*1.4);
    shape(peak,0x17535b, x,y+s*1.5,z, s,s*2);
    shape(peak,0x28726a, x,y+s*2.3,z, s*.76,s*1.9);
    shape(peak,0x469170, x,y+s*3,z, s*.5,s*1.5);
  }

  // A single draw call for the tufts and wildflowers. Leave the centre path open.
  function makeMeadow() {
    const material = new THREE.MeshStandardMaterial({flatShading:true});
    materials.set("meadow", material);
    const grass = new THREE.InstancedMesh(gem, material, 2400);
    const stem = new THREE.Object3D(), color = new THREE.Color();
    for (let i=0; i<grass.count; i++) {
      const r = 10.8 * Math.sqrt((i+1)/grass.count), a = i * 2.4;
      const x = Math.sin(a)*r, z = Math.cos(a)*r;
      const flower = i%9 === 0, height = .08 + .06*Math.sin(i*17);
      stem.position.set(x + Math.sign(x)*1.45*(1-r/11), flower ? .16 : height, z);
      stem.rotation.z = .45*Math.sin(i);
      stem.scale.set(.046,flower ? .07 : height,.05);
      stem.updateMatrix();
      grass.setMatrixAt(i,stem.matrix);
      grass.setColorAt(i,color.setHex(flower ? (i%2 ? 0xffb734 : 0xffebe1) : (i%2 ? 0x478c53 : 0x9ac759)));
    }
    grass.receiveShadow = true;
    world.add(grass);
    return grass;
  }

  function makeSky() {
    const positions = sky.attributes.position, colors = new Float32Array(positions.count*3);
    const zenith = new THREE.Color(0x3989be), tint = new THREE.Color();
    for (let i=0; i<positions.count; i++) {
      tint.setHex(0xffd7a9).lerp(zenith, THREE.MathUtils.smoothstep(positions.getY(i), -.19, .1));
      tint.toArray(colors, i*3);
    }
    sky.setAttribute("color", new THREE.BufferAttribute(colors,3));
    const haze = new THREE.MeshBasicMaterial({vertexColors:true, fog:false, side:THREE.BackSide});
    const glow = new THREE.MeshBasicMaterial({color:0xfffae0, fog:false});
    materials.set("sky", haze);
    materials.set("sun", glow);
    const dome = new THREE.Mesh(sky,haze), disc = new THREE.Mesh(sky,glow);
    dome.scale.setScalar(180);
    disc.position.set(22,-8,-125);
    disc.scale.setScalar(7);
    world.add(dome,disc);
  }

  function makeIsland() {
    makeSky();
    scene.fog = new THREE.FogExp2(0xffd1ac, .018);
    scene.add(new THREE.HemisphereLight(0xfff7ee, 0x9382ab, 1.7));
    shape(cliff,0x5e484e, 0,-6,0, 12,11);
    shape(stone,0x70ab5c, 0,-.38,0, 12,.76);
    for (let i=0; i<12; i++) {
      const a = i * Math.PI / 6;
      if (i !== 6 && i !== 0) pine(Math.sin(a)*11.3,0,Math.cos(a)*11.3, .73 + i%4*.22);
      const x = Math.sin(a+.2)*8.6, z = Math.cos(a+.2)*8.6;
      shape(gem,0x607080, x,0,z, .87,.76,.68);
      shape(gem,0x869695, x+.69,0,z+.35, .54,.43,.51);
    }
    for (let i=0; i<12; i++) {
      const a = (i+.5) * Math.PI / 6, r = 35 + (i%3)*9;
      const x = Math.sin(a)*r, z = Math.cos(a)*r, y = (i%5)*1.5-7;
      shape(cliff,0x54405b, x,y-6,z, 6,12);
      shape(stone,0x558c73, x,y,z, 6,.65);
      pine(x,y,z,1.3);
      pine(x+2,y,z+1,.75);
    }
    for (let i=0; i<8; i++) {
      shape(stone,0xe5c79c, Math.sin(i)*.24,0,4-i, .93,.06,.41);
    }
    shape(stone,0x504054, 0,.16,-4, 1,.32);
    shape(stone,0xe8a13b, 0,.36,-4, .83,.1);
    shape(stone,0x534761, 0,.57,-4, .63,.33);
    const ring = shape(hoop,0xf5ad3e, 0,1.95,-4, 1.08,1.08);
    const crystal = shape(gem,beaconColor, 0,1.95,-4, .44,.78);
    const light = new THREE.PointLight(beaconColor,0,8);
    light.position.set(0,2,-3.2);
    world.add(light);
    return {crystal,ring,light};
  }

  const sun = new THREE.DirectionalLight(0xffe4b0, 2.3);
  sun.position.set(8,14,-6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024,1024);
  Object.assign(sun.shadow.camera, {left:-13,right:13,top:13,bottom:-13});
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias = .035;
  scene.add(sun);
})();
