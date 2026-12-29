// Direct projection of engine transforms. No second skeleton, view-model arm or custom poses.
const T = THREE;
// Match OBL's face fans, per-face sRGB and hard edges. No runtime materials from imported data.
function geometry(source) {
  let count = 0;
  for (const face of source.faces) count += 3 * (face.i.length - 2);
  const xyz = new Float32Array(count * 3), rgb = new Float32Array(count * 3);
  let at = 0;
  const color = new T.Color(), verts = source.verts;
  function vertex(i) {
    xyz[at] = verts[i * 3]; xyz[at + 1] = verts[i * 3 + 1]; xyz[at + 2] = verts[i * 3 + 2];
    color.toArray(rgb, at);
    at += 3;
  }
  for (const face of source.faces) {
    const c = face.color, indices = face.i;
    color.setRGB(c[0] / 255, c[1] / 255, c[2] / 255, T.SRGBColorSpace);
    for (let i = 2; i < indices.length; i++) {
      vertex(indices[0]); vertex(indices[i - 1]); vertex(indices[i]);
    }
  }
  const mesh = new T.BufferGeometry();
  mesh.setAttribute("position", new T.BufferAttribute(xyz, 3));
  mesh.setAttribute("color", new T.BufferAttribute(rgb, 3));
  mesh.computeVertexNormals();
  return mesh;
}

function drawPlayer(root, pose) {
  const cache = new Map(), meshes = [], effects = [];
  const material = new T.MeshLambertMaterial({ vertexColors:true, side:T.FrontSide });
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
  function visit(node) {
    if (!node.visible || !portrait && node.cameraHidden || node.smokeOpacity === 0) return;
    if (node.instanceData) effect(node);
    else if (node.geometry) {
      const source = node.geometry;
      let geo = cache.get(source);
      if (!geo) { geo = geometry(source); cache.set(source,geo); }
      let mesh = meshes[used];
      if (!mesh) {
        mesh = new T.Mesh(geo,material);
        mesh.matrixAutoUpdate = false;
        pose.add(mesh);
        meshes.push(mesh);
      }
      mesh.geometry = geo;
      mesh.castShadow = source.castShadow !== false;
      mesh.visible = true;
      mesh.matrix.fromArray(node.world);
      mesh.matrixWorldNeedsUpdate = true;
      used++;
    }
    const children = node.children;
    for (let i=0; i<children.length; i++) visit(children[i]);
  }
  function clear() {
    pose.clear();
    meshes.length = 0;
    for (const {mesh} of effects) {
      mesh.dispose();
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    effects.length = 0;
    for (const g of cache.values()) g.dispose();
    cache.clear();
  }
  function sync(preview = false) {
    portrait = preview;
    used = 0;
    for (let i=0;i<effects.length;i++) effects[i].mesh.visible = false;
    visit(root);
    for (let i=used;i<meshes.length;i++) meshes[i].visible = false;
  }
  function dispose() { pose.removeFromParent(); clear(); material.dispose(); }
  return { sync, clear, dispose };
}
const sdk = Object.freeze({ apiVersion:1, maxBytes:reader.LIMITS.bytes, open,
  bodies:Object.freeze({oldest:"hero-1",newest:"hero-1",older:"default",newer:"default"}),
  inspect(bytes) { return decode(bytes).character.handle; },
  bananaGeometry() { return geometry(BL.models.bananaGeometry()); },
  // Trusted local model builders get geometry helpers only.
  primary(build) { return build(BL.models); }
});
