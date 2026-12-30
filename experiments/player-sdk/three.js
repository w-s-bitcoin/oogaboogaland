// Direct projection of engine transforms. No second skeleton, view-model arm or custom poses.
const T = THREE;
// The native sculpt shares smooth normals across face colours. Three stores
// separate corners for those colours, so sum on the original vertices first.
function sculptSurface(source,mesh,indices,smooth) {
  const v=source.verts, given=source.normals;
  if (smooth) {
    smooth.fill(0);
    for (let f=0;f<source.faces.length;f++) {
      const ids=source.faces[f].i;
      let x=0,y=0,z=0;
      for (let i=0;i<ids.length;i++) {
        const a=3*ids[i], b=3*ids[(i+1)%ids.length];
        x+=(v[a+1]-v[b+1])*(v[a+2]+v[b+2]);
        y+=(v[a+2]-v[b+2])*(v[a]+v[b]);
        z+=(v[a]-v[b])*(v[a+1]+v[b+1]);
      }
      for (let i=0;i<ids.length;i++) {
        const j=3*ids[i];
        smooth[j]+=x; smooth[j+1]+=y; smooth[j+2]+=z;
      }
    }
  }
  const {position,normal}=mesh.attributes;
  for (let i=0;i<indices.length;i++) {
    const j=indices[i];
    if (source.dynamic) position.setXYZ(i,v[j],v[j+1],v[j+2]);
    const n=given && (given[j] || given[j+1] || given[j+2]) ? given : smooth;
    if (!n) continue;
    const scale=1/(Math.hypot(n[j],n[j+1],n[j+2]) || 1);
    normal.setXYZ(i,n[j]*scale,n[j+1]*scale,n[j+2]*scale);
  }
  normal.needsUpdate=true;
  if (source.dynamic) {
    position.needsUpdate=true;
    mesh.computeBoundingSphere();
    mesh.userData.revision=source.revision;
  }
}
// Match OBL's face fans and per-face sRGB. No runtime materials from imported data.
function geometry(source) {
  let count = 0;
  for (const face of source.faces) count += 3 * (face.i.length - 2);
  const xyz = new Float32Array(count * 3), rgb = new Float32Array(count * 3);
  const finish = new Float32Array(count * 2);
  const corners=source.smooth || source.normals || source.dynamic ? new Uint32Array(count) : null;
  let at = 0, index = 0, emission, gloss;
  const color = new T.Color(), verts = source.verts;
  function vertex(i) {
    if (corners) corners[at/3]=i*3;
    xyz[at] = verts[i * 3]; xyz[at + 1] = verts[i * 3 + 1]; xyz[at + 2] = verts[i * 3 + 2];
    color.toArray(rgb, at);
    finish[at/3*2] = emission;
    finish[at/3*2+1] = gloss;
    at += 3;
  }
  for (const face of source.faces) {
    const c = face.color, indices = face.i;
    emission = face.emissive || 0;
    // Three's normalized Phong highlight uses the bright glass specular colour.
    // Keep wax reflections faint where the skin meets matte facial details.
    gloss = index < source.glassFaces ? 1 : index < source.glossFaces ? 0.015 : 0;
    index++;
    color.setRGB(c[0] / 255, c[1] / 255, c[2] / 255, T.SRGBColorSpace);
    for (let i = 2; i < indices.length; i++) {
      vertex(indices[0]); vertex(indices[i - 1]); vertex(indices[i]);
    }
  }
  const mesh = new T.BufferGeometry();
  mesh.setAttribute("position", new T.BufferAttribute(xyz, 3));
  mesh.setAttribute("color", new T.BufferAttribute(rgb, 3));
  mesh.setAttribute("finish", new T.BufferAttribute(finish, 2));
  mesh.computeVertexNormals();
  if (corners) {
    const smooth=source.smooth ? new Float32Array(verts.length) : null;
    sculptSurface(source,mesh,corners,smooth);
    if (source.dynamic) {
      mesh.userData.corners=corners;
      mesh.userData.smooth=smooth;
    }
  }
  return mesh;
}

// One land-owned object (or group) per point. Only the parent frame is ours.
// The native hands turn in opposite directions. Align +Y with a tool's haft
// and undo the shortened arm scale, as OBL does for the club.
const attachmentPoints = Object.freeze(["rightHand","leftHand","head","back","mouth"]);
function attachments(cave, pose) {
  const slots = new Array(attachmentPoints.length).fill(null);
  const upright = new T.Matrix4().makeRotationX(Math.PI/2);
  const right = new T.Matrix4().makeRotationY(-Math.PI/2).multiply(upright);
  const left = new T.Matrix4().makeRotationY(Math.PI/2).multiply(upright);
  const offset = new T.Matrix4();
  let disposed = false;
  function release(index) {
    const frame = slots[index];
    if (!frame) return;
    slots[index] = null;
    frame.removeFromParent();
    frame.clear();
  }
  function attach(point, object) {
    if (disposed) throw new Error("Visitor has left");
    const index = attachmentPoints.indexOf(point);
    if (index<0) throw new Error("Unknown attachment point: "+point);
    if (!(object instanceof T.Object3D) || object.parent || object===pose || object.getObjectById(pose.id))
      throw new Error("Attach an unparented Three.js object");
    release(index);
    const frame = slots[index] = new T.Group();
    frame.name = point;
    frame.matrixAutoUpdate = frame.visible = false;
    frame.add(object);
    pose.add(frame);
    return () => { if (slots[index]===frame) release(index); };
  }
  function sync(portrait) {
    const parts = cave.parts;
    for (let i=0;i<slots.length;i++) {
      const frame = slots[i];
      if (!frame) continue;
      const name = attachmentPoints[i];
      let part;
      if (name==="rightHand" || name==="leftHand") {
        const r = name==="rightHand", scale = 1/cave.armScale;
        part = r ? parts.fingersR : parts.fingersL;
        offset.makeScale(scale,scale,scale).multiply(r ? right : left);
      } else if (name==="back") {
        part = parts.torso;
        // OBL's sling line is 0.28 body heights above the hip.
        offset.makeTranslation(0,.28*cave.traits.height,-cave.back);
      } else {
        part = parts.head;
        const {min,max} = BL.scene.boundsOf(cave.headOpen);
        if (name==="head") offset.makeTranslation(0,max[1],0);
        else offset.makeTranslation(0,min[1]+(max[1]-min[1])*.3,max[2]);
      }
      frame.visible = portrait || name!=="back" || !BL.scene.hiddenFromCamera(parts.head);
      for (let n=part;n;n=n.parent) {
        if (!n.visible || n.smokeOpacity===0 || !portrait && n.cameraHidden) frame.visible = false;
      }
      frame.matrix.fromArray(part.world).multiply(offset);
      frame.matrixWorldNeedsUpdate = true;
    }
  }
  function dispose() {
    disposed = true;
    for (let i=0;i<slots.length;i++) release(i);
  }
  return {attach,sync,dispose};
}

function drawPlayer(root, pose, cave) {
  const cache = new Map(), meshes = [], effects = [];
  const props = attachments(cave,pose);
  // The land lights the body. Preserve OBL's per-face emission, crown finish and veil fades.
  function surface(transparent) {
    const material = new T.MeshPhongMaterial({vertexColors:true, specular:0xaaaaaa, shininess:42,
      transparent, depthWrite:!transparent});
    material.userData.glow = {value:1};
    material.onBeforeCompile = shader => {
      shader.uniforms.oogaGlow = material.userData.glow;
      shader.vertexShader = "attribute vec2 finish; varying vec2 finishV;\n" +
        shader.vertexShader.replace("#include <begin_vertex>","#include <begin_vertex>\nfinishV = finish;");
      shader.fragmentShader = "uniform float oogaGlow; varying vec2 finishV;\n" + shader.fragmentShader
        .replace("#include <specularmap_fragment>","#include <specularmap_fragment>\nspecularStrength *= finishV.y;")
        .replace("#include <opaque_fragment>","outgoingLight = mix(outgoingLight, diffuseColor.rgb, clamp(oogaGlow * finishV.x, 0.0, 1.0));\n#include <opaque_fragment>");
    };
    return material;
  }
  const material = surface(false);
  let used = 0, portrait = false;
  // Power bursts and mask puffs are world-space batches, not single parts of the skeleton.
  // Each engine instance carries a matrix and four appearance values. Reuse the GPU buffers.
  function effect(node) {
    const data = node.instanceData, count = node.instanceCount;
    if (!count) return;
    let batch = 0;
    while (batch<effects.length && effects[batch].node!==node) batch++;
    if (batch===effects.length) {
      const capacity = data.length/20, geo = geometry(node.geometry), rgb = geo.getAttribute("color").array;
      const tint = new T.InstancedBufferAttribute(new Float32Array(capacity*4),4);
      geo.setAttribute("color",tint);
      const mesh = new T.InstancedMesh(geo,new T.MeshBasicMaterial({vertexColors:true,transparent:true,depthWrite:false}),capacity);
      mesh.frustumCulled = false;
      effects.push({node,mesh,tint,rgb});
      pose.add(mesh);
    }
    const {mesh,tint,rgb} = effects[batch], matrix = mesh.instanceMatrix.array;
    for (let i=0;i<count;i++) {
      const at = i*20, light = data[at+16], opacity = data[at+18];
      for (let j=0;j<16;j++) matrix[i*16+j] = data[at+j];
      tint.setXYZW(i,rgb[0]*light,rgb[1]*light,rgb[2]*light,opacity<=-1 ? -1-opacity : 1);
    }
    mesh.count = count;
    mesh.visible = mesh.instanceMatrix.needsUpdate = tint.needsUpdate = true;
  }
  function visit(node, companion) {
    if (!node.visible || !portrait && node.cameraHidden || node.smokeOpacity === 0) return;
    if (portrait && node===cave.pet?.node) companion = true;
    if (node.instanceData) effect(node);
    else if (node.geometry) {
      const source = node.geometry;
      let geo = cache.get(source);
      if (!geo) { geo = geometry(source); cache.set(source,geo); }
      else if (source.dynamic && geo.userData.revision!==source.revision)
        sculptSurface(source,geo,geo.userData.corners,geo.userData.smooth);
      let mesh = meshes[used];
      if (!mesh) {
        mesh = new T.Mesh(geo,material);
        mesh.matrixAutoUpdate = false;
        pose.add(mesh);
        meshes.push(mesh);
      }
      mesh.geometry = geo;
      const faded = node.smokeOpacity < 1;
      const glow = node.glow;
      mesh.userData.companion = companion;
      if (faded || glow!==1) {
        const own = faded ? (mesh.userData.veil ||= surface(true)) : (mesh.userData.lit ||= surface(false));
        own.opacity = faded ? node.smokeOpacity : 1;
        own.userData.glow.value = glow;
        mesh.material = own;
      } else mesh.material = material;
      mesh.castShadow = !faded && source.castShadow !== false;
      mesh.visible = true;
      mesh.matrix.fromArray(node.world);
      mesh.matrixWorldNeedsUpdate = true;
      used++;
    }
    const children = node.children;
    for (let i=0; i<children.length; i++) visit(children[i],companion);
  }
  function clear() {
    for (const mesh of meshes) {
      mesh.removeFromParent();
      mesh.userData.veil?.dispose();
      mesh.userData.lit?.dispose();
    }
    meshes.length = 0;
    for (const {mesh} of effects) {
      mesh.removeFromParent();
      mesh.dispose();
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    effects.length = 0;
    for (const g of cache.values()) g.dispose();
    cache.clear();
  }
  // OBL applies the player's authored joints for the draw only. Copy the matrices
  // inside the same scope, before the engine restores the simulation pose.
  const draw = BL.scene.withDrawPoses(() => {
    BL.scene.updateWorld(root);
    used = 0;
    for (let i=0;i<effects.length;i++) effects[i].mesh.visible = false;
    visit(root,false);
    props.sync(portrait);
    for (let i=used;i<meshes.length;i++) meshes[i].visible = false;
  });
  function sync(preview = false) { portrait = preview; draw(root); }
  function dispose() { pose.removeFromParent(); props.dispose(); clear(); material.dispose(); }
  return { sync, clear, dispose, attach:props.attach };
}
// A fixed local supply. Copy the native tile transforms once and swap just
// the shared tile geometry when the camera crosses the hub's detail threshold.
function bananaPile(level) {
  const layout=pileLayout(level), {shell,eye}=layout;
  const material=new T.MeshStandardMaterial({vertexColors:true,roughness:.81,envMapIntensity:.42});
  const core=new T.Mesh(geometry(layout.core.geometry),material);
  core.position.copy(layout.core.position);
  core.scale.copy(layout.core.scale);
  const near=geometry(layout.shellGeometry),far=geometry(layout.distantShellGeometry);
  const fruit=new T.InstancedMesh(near,material,shell.instanceCount);
  const matrix=new T.Matrix4(), object=new T.Group();
  for (let i=0;i<shell.instanceCount;i++) fruit.setMatrixAt(i,matrix.fromArray(shell.instanceData,i*20));
  core.castShadow=core.receiveShadow=fruit.receiveShadow=true;
  object.add(core,fruit);
  function update(camera) {
    camera.getWorldPosition(eye);
    object.worldToLocal(eye);
    layout.updateDetail();
    fruit.geometry=shell.geometry===layout.shellGeometry ? near : far;
    fruit.castShadow=fruit.geometry===near;
  }
  function dispose() {
    object.removeFromParent();
    fruit.dispose();
    core.geometry.dispose();
    near.dispose();
    far.dispose();
    material.dispose();
  }
  return {object,core,level,radius:layout.footprint,update,dispose};
}
const sdk = Object.freeze({ version:oogaSDKVersion, primaryCombat:oogaPrimaryCombat, apiVersion:1, maxBytes:reader.LIMITS.bytes, open, attachmentPoints, bananaPile,
  bodies:characterVersions.defaults, resolve:characterVersions.resolve,
  hats:hats.items, pets:catalog.PET_SPECIES, items:catalog.slotItems, checkEquipment, parseOutfits,
  inspect(bytes) { return decode(bytes).character.handle; },
  bananaGeometry() { return geometry(BL.models.bananaGeometry()); },
  // Trusted local model builders get geometry helpers only.
  primary(build) { return build(BL.models); }
});
