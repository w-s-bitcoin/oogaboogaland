// A land can expose a water surface above its terrain. Keep the body low
// enough to swim, but keep the camera above the visible water.
function swimming(groundAt,waterAt,splash,fx) {
  const models=BL.models;
  const mempoolIsland={
    localX:x=>x, localZ:(_,z)=>z,
    water:{splash:splash || (()=>{})},
    afloat(x,z,y,draught) {
      const level=waterAt(x,z);
      return Math.abs(y-(level-draught))<.12 && level-draught>groundAt(x,z,y,y);
    }
  };
  /* MEMPOOL */
  // Short rigs can have a low face under a very tall crown. Keep their mouth
  // attachment clear, using the rest pose so a stroke cannot move the floor.
  function swimHeight(body) {
    if (!body) return CLOSE_VIEW.eyeHeight;
    const head=body.template.parts.head, bounds=BL.scene.boundsOf(body.headOpen);
    const mouth=body.baseY+head.position.y+head.scale.y*(bounds.min[1]+(bounds.max[1]-bounds.min[1])*.3);
    const height=body.visualHeight ?? body.bodyHeight;
    // Leave room for the lowest point of the sculling cycle.
    const limit=mouth+(body.legForm?.lift || 0)-.12;
    return Math.min(height,Math.max(height*.3,limit)/OOGA_DRAUGHT);
  }
  function support(x,z,y=Infinity,previous=y,body) {
    const bed=groundAt(x,z,y,previous,body);
    const level=waterAt(x,z);
    if (level<=bed) return bed;
    const up=level-swimHeight(body)*OOGA_DRAUGHT;
    if (up<=bed) return bed;
    // A rising tide lifts a grounded visitor one step at a time.
    if (!body || body.hop===0 && body.hopV<=0) {
      return Math.max(bed,Math.min(up,Math.max(y,previous)+BL.pilot.WALK.step));
    }
    return up;
  }
  function surface(x,z) { return Math.max(groundAt(x,z),waterAt(x,z)); }
  function pose(body,time) {
    floatPose(body,body.root.position.y-body.baseY,swimHeight(body),body.phase,time);
    return !!body.poolSwimming;
  }
  return {support,surface,pose};
}
