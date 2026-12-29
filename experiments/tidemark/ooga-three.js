// Renderer boundary. Only the page's copy of the OBL reader knows the wire format.
// All meshes, the carried tool and the follower come from the same validated bake.
const OogaThree = (() => {
  "use strict";
  const T = THREE, baked = BL.characterBaked;
  const bodies = Object.freeze({ oldest: "hero-1", newest: "hero-1", older: "default", newer: "default" });

  function decode(bytes) {
    if (bytes.byteLength > baked.LIMITS.bytes) throw new Error("File exceeds 2 MiB");
    const data = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    const issue = baked.validate(data);
    if (issue || data.body !== bodies.oldest) throw new Error("Unsupported character");
    return data;
  }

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

  function create(bytes) {
    const data = decode(bytes), handle = data.character.handle;
    const model = baked.restore(data, { name: handle });
    // Reuse the island's ground track, articulated sections and tongue. Only trusted
    // host code runs. A differently shaped pet keeps its normal static appearance.
    const dog = model.parts.dog;
    const python = dog?.skins?.neck && BL.pythonPet.create({
      root: model.root, parts: model.parts, baseY: 0,
      pet: { node: dog, side: dog.position.x, back: -dog.position.z, lift: 0, feet: 0, eye: {} }
    });
    const nodes = new Map(), geometries = new Map();
    // A sheet can have two coincident, oppositely wound faces with distinct colors.
    // Cull the back face, as OBL does, so the two colors never fight for depth.
    const material = new T.MeshLambertMaterial({ vertexColors: true, side: T.FrontSide });
    function convert(n) {
      const g = n.geometry;
      if (g && !geometries.has(g)) geometries.set(g, geometry(g));
      const obj = g ? new T.Mesh(geometries.get(g), material) : new T.Group();
      obj.position.copy(n.position);
      obj.rotation.set(n.rotation.x, n.rotation.y, n.rotation.z, "YXZ");
      if (n.quaternion) obj.quaternion.fromArray(n.quaternion).normalize();
      obj.scale.copy(n.scale);
      obj.visible = n.visible;
      obj.castShadow = true;
      nodes.set(n, obj);
      for (const child of n.children) obj.add(convert(child));
      return obj;
    }
    const actor = new T.Group(), root = convert(model.root);
    actor.add(root);
    const part = key => nodes.get(model.parts[key]);
    const head = part("head"), left = part("armL"), right = part("armR");
    const legL = part("legL"), legR = part("legR"), item = part("club"), pet = part("dog");
    const base = root.position.y, leftX = left.rotation.x, rightX = right.rotation.x;
    const headY = head.rotation.y, height = model.traits.height || data.character.look.height || 1;
    // Fit the tallest head into the same camera envelope without scaling individual joints.
    root.updateMatrixWorld(true);
    const top = new T.Box3().setFromObject(head, true).max.y;
    const scale = Math.min(1.48, 1.87 / Math.max(top, 0.01));
    actor.scale.setScalar(scale);
    if (pet) {
      pet.removeFromParent();
      pet.position.set(1.3, 0, 0);
      pet.scale.multiplyScalar(scale * 0.82);
    }
    const joints = [];
    if (python) {
      dog.scale.x = pet.scale.x;
      // The tongue begins hidden. Keep it in the pose update so it can flick.
      for (const section of dog.children) joints.push(section, ...section.children);
    }
    function stepPython(dt) {
      dog.position.x = pet.position.x;
      dog.position.z = pet.position.z;
      dog.rotation.y = pet.rotation.y;
      python.update(dt);
      for (let i = 0; i < joints.length; i++) {
        const source = joints[i], target = nodes.get(source);
        target.position.copy(source.position);
        target.rotation.set(source.rotation.x, source.rotation.y, source.rotation.z, "YXZ");
        target.scale.copy(source.scale);
        target.visible = source.visible;
      }
    }
    const capabilities = Object.freeze({
      body: data.body, carriedItem: !!item, companion: python ? "python-ground-v1" : pet ? "static" : "none"
    });
    let phase = 0;
    function animate(dt, time, speed, charge, strike, carrying) {
      phase += speed * dt * 4.4 / height;
      const moving = Math.min(speed / 2.6, 1);
      const step = Math.sin(phase) * moving;
      root.position.y = base + Math.abs(step) * 0.041 + 0.006 * Math.sin(2.4 * time);
      root.rotation.x = 0.065 * moving - charge * 0.11 + strike * 0.18;
      root.rotation.y = step * 0.075 - charge * 0.38 + strike * 0.2;
      legL.rotation.x = 0.58 * step;
      legR.rotation.x = -legL.rotation.x;
      left.rotation.x = leftX - 0.43 * step + 0.035 * Math.sin(time * 2);
      right.rotation.x = rightX + step * (carrying ? 0.18 : 0.43) - charge * 1.32 + strike * 0.38;
      right.rotation.z = model.parts.armR.rotation.z - 0.27 * charge;
      head.rotation.y = headY + Math.sin(time * 1.1) * 0.07 - root.rotation.y * 0.65;
      item.visible = carrying;
      if (python) stepPython(dt);
    }
    function dispose() {
      actor.removeFromParent();
      pet?.removeFromParent();
      for (const g of geometries.values()) g.dispose();
      material.dispose();
    }
    return { actor, pet, handle, capabilities, version: data.body, animate, dispose };
  }
  return Object.freeze({ create, bodies, apiVersion: 1, maxBytes: baked.LIMITS.bytes });
})();
