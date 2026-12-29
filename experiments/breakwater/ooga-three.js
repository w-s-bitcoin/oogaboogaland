// These are the host's choices. The SDK owns the player's camera, rig, controls and gear.
function bellMallet(sdk) {
  return sdk.primary(({box,merge}) => {
    const handle = box({w:0.06,h:0.84,d:0.06,color:"#723a22",offset:{y:0.24}});
    const head = box({w:0.48,h:0.24,d:0.22,color:"#306158",offset:{y:0.58}});
    const collar = side => box({w:0.055,h:0.25,d:0.23,color:"#ffd47b",offset:{x:side*0.17,y:0.58}});
    return {geometry:merge(handle,head,collar(-1),collar(1)),rest:{x:0,y:0,z:0.28},swing:"back"};
  });
}

// The side grip leaves room for a low hand to carry the light above the pier.
function pierLantern(T) {
  const handle = new T.Group();
  const metal = new T.MeshStandardMaterial({color:0x174451,metalness:.48,roughness:.33});
  const brass = new T.MeshStandardMaterial({color:0xf6ad51,metalness:.55,roughness:.34});
  const glass = new T.MeshBasicMaterial({color:new T.Color(4,1.4,.27)});
  function add(geometry,material,y,x=.23) {
    const mesh = new T.Mesh(geometry,material);
    mesh.position.set(x,y,0);
    handle.add(mesh);
    return mesh;
  }
  add(new T.TorusGeometry(.09,.014,6,20),brass,0,.09);
  add(new T.CylinderGeometry(.049,.115,.06,12),metal,.17);
  add(new T.CylinderGeometry(.097,.097,.019,12),brass,.137);
  add(new T.CylinderGeometry(.063,.072,.152,12),glass,.057);
  add(new T.CylinderGeometry(.1,.084,.044,12),metal,-.038);
  add(new T.CylinderGeometry(.096,.096,.015,12),brass,-.011);
  for (let i=0;i<4;i++) {
    const post=add(new T.CylinderGeometry(.008,.008,.16,6),metal,.067);
    post.position.x+=(i&1 ? 1 : -1)*.061;
    post.position.z=(i&2 ? 1 : -1)*.061;
  }
  const inverse = new T.Quaternion(), swing = new T.Quaternion(), facing = new T.Quaternion();
  const up = new T.Vector3(0,1,0), axis = new T.Vector3(), lag = new T.Vector3();
  let drop;
  function take(player) {
    if (drop) return;
    drop = player.attach("leftHand",handle);
    lag.set(0,0,0);
  }
  function putAway() { drop?.(); drop=null; }
  function step(dt,player) {
    if (!drop) return;
    const frame=handle.parent;
    handle.visible=!player.cave.weapon.equipped && !player.cave.pet?.drive;
    if (!handle.visible || !frame.visible) { lag.set(0,0,0); return; }
    const m=frame.matrix.elements;
    if (!lag.y) lag.set(m[12],1,m[14]);
    const k=1-Math.exp(-dt*14);
    lag.x+=(m[12]-lag.x)*k;
    lag.z+=(m[14]-lag.z)*k;
    axis.set(m[12]-lag.x,1.1,m[14]-lag.z).normalize();
    swing.setFromUnitVectors(up,axis);
    frame.getWorldQuaternion(inverse).invert();
    facing.setFromAxisAngle(up,player.cave.root.rotation.y);
    handle.quaternion.copy(inverse).multiply(swing).multiply(facing);
  }
  function dispose() {
    putAway();
    for (const mesh of handle.children) mesh.geometry.dispose();
    metal.dispose(); brass.dispose(); glass.dispose();
  }
  return {take,putAway,step,dispose};
}
