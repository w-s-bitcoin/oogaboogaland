// Contract: import an actual hero-1 python, bend it around a corner, stop and remount.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createOogaSDK } from "../../untracked/tidemark/ooga-three-1.mjs";
import THREE from "../../untracked/tidemark/three.cjs";

const sdk = createOogaSDK(THREE);
const input = readFileSync(process.argv[2] || new URL("../../src/characters-baked/w-s-bitcoin.json", import.meta.url));
assert.throws(() => sdk.create(Buffer.from("{}")));
assert.throws(() => sdk.create(new Uint8Array(sdk.maxBytes + 1)));
const scene = new THREE.Scene();
for (let visit = 0; visit < 2; visit++) {
  const rig = sdk.create(input), pet = rig.pet;
  assert.equal(rig.capabilities.companion, "python-ground-v1");
  scene.add(rig.actor, pet);
  pet.scale.setScalar(1);
  const tail = pet.children[0], head = pet.children.at(-1);
  const position = node => node.getWorldPosition(new THREE.Vector3());
  let low = Infinity, high = -Infinity, sawTongue = false, hidTongue = false;
  for (let frame = 0; frame <= 200; frame++) {
    pet.position.set(Math.min(28, Math.max(0, frame - 60)) * 0.05, 0, Math.min(60, frame) * 0.05);
    rig.animate(1/60, frame/60, frame > 88 ? 0 : 3, 0, 0, true);
    const tip = position(head);
    if (frame >= 20 && frame <= 60) {
      low = Math.min(low, tip.x); high = Math.max(high, tip.x);
    }
    if (frame === 80) {
      assert.ok(tip.x - position(tail).x > 1 && position(tail).z > tip.z, "tail should trace the previous heading");
      assert.ok(tip.y < 0.2, "head should be low in motion");
    }
    if (head.children[0].visible) sawTongue = true;
    else hidTongue = true;
  }
  assert.ok(sawTongue && hidTongue && high - low > 0.2, "tongue and lateral wave");
  assert.ok(position(head).y > 0.35, "raises its head at rest");
  rig.dispose();
  assert.equal(scene.children.length, 0);
}
console.log("Python motion, repeated visits and invalid input passed");
