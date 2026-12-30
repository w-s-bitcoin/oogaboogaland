// One island presentation pool per connected visit. Roster IDs live for a
// socket. The numeric keys used by the native animation pool stay local.
function roomPlayers({root,pose,cave,camera,crew,fx,display,remoteLooks,water,send}) {
  const peers=new Map(), remotes=new Map();
  let serial=0, joined=false, clock=0, next=0, last=-Infinity, policy;
  const packet=new Array(31), previous=new Array(31);
  const rounded=n=>Math.round(n*1000)/1000;
  const angle=n=>rounded(Math.atan2(Math.sin(n),Math.cos(n)));
  function publish(force) {
    if (!joined || (!force && (!peers.size || clock<next))) return;
    next=clock+1/15-1e-6;
    const v=BL.crew.visualState(cave), p=cave.root.position;
    const pet=policy.pets && BL.petControl.sample(v);
    packet.length=pet ? 36 : 31;
    packet[0]=rounded(p.x); packet[1]=rounded(p.y-cave.baseY); packet[2]=rounded(p.z);
    packet[3]=angle(cave.root.rotation.y);
    packet[4]=policy.jetpack ? BL.crew.jetFlags(cave) : 0;
    packet[5]=policy.weapons==="visitor" ? BL.crew.weaponFlags(cave) : 0;
    packet[6]=policy.abilities ? v.signature : 0;
    packet[7]=Math.round((v.jetFuel ?? 1)*100);
    for (let i=0;i<v.length;i++) packet[8+i]=v[i];
    if (pet) for (let i=0;i<5;i++) packet[31+i]=i===3 ? angle(pet[i]) : rounded(pet[i]);
    let changed=previous.length!==packet.length;
    previous.length=packet.length;
    for (let i=0;i<packet.length;i++) {
      if (previous[i]!==packet[i]) changed=true;
      previous[i]=packet[i];
    }
    if (!force && !changed && clock-last<1) return;
    last=clock;
    send(packet);
  }
  Object.assign(BL.net,{remotes,serverNow:()=>clock*1000,subscribeChat:()=>()=>{}});
  BL.equipment={
    clear(){},
    applyRemote(body,id) {
      const rec=remotes.get(id);
      if (rec.dressed===body) return;
      body.phase=0;
      dressVisitor(body,rec.look);
      BL.petPresence.apply(body,null,null,!policy.pets || rec.look.away);
      rec.dressed=body;
    }
  };
  const pool=BL.remotePlayers.create({root,crew,fx,posed(body,feet,rec) {
    if (water) water.pose(body,clock);
    const label=rec.label;
    if (!label) return;
    const p=body.root.position, eye=camera.position;
    const dist=Math.hypot(eye.x-p.x,eye.y-p.y,eye.z-p.z);
    label.visible=body.root.visible && dist<32;
    // Reserve the perch even while the pet is walking, so its hop does
    // not move the label or put its head in front of the text.
    const ride=!body.petAway && body.pet?.ride;
    const clearance=ride && !ride.seat.shoulder ? .31 : .13;
    label.position.set(p.x,feet+body.visualHeight+clearance,p.z);
    const height=Math.min(.55,Math.max(.09,dist*.029));
    label.scale.set(height*label.userData.aspect,height,1);
  }});
  function nameplate(handle) {
    if (!host.document.createElement) return null;
    const canvas=host.document.createElement("canvas"), ctx=canvas.getContext("2d");
    if (!ctx) return null;
    const font="bold 36px system-ui";
    ctx.font=font;
    canvas.width=Math.ceil(ctx.measureText(handle).width)+52;
    canvas.height=64;
    ctx.font=font;
    ctx.fillStyle="rgba(10,32,41,.84)";
    ctx.beginPath();
    ctx.roundRect(0,0,canvas.width,64,32);
    ctx.fill();
    ctx.fillStyle="#fff6df";
    ctx.textBaseline="middle";
    ctx.fillText(handle,26,32);
    const map=new THREE.CanvasTexture(canvas);
    map.colorSpace=THREE.SRGBColorSpace;
    const label=new THREE.Sprite(new THREE.SpriteMaterial({map,depthWrite:false,toneMapped:false}));
    label.userData.aspect=canvas.width/canvas.height;
    label.visible=false;
    pose.add(label);
    return label;
  }
  function forget(peer) {
    if (!peer.rec) return;
    const {id,body,label}=peer.rec;
    if (label) {
      label.removeFromParent();
      label.material.map.dispose();
      label.material.dispose();
    }
    remotes.delete(id);
    BL.models.forgetCharacter(body);
    BL.characters.unmeet(body);
    peer.rec=null;
    display.clear();
  }
  function profile(peer,msg) {
    const name=peer.handle;
    let data=peer.data, look;
    try {
      if (msg.bytes!==undefined) {
        data=msg.bytes===null ? null : decode(msg.bytes);
        if (data && (data.character.handle!==name || BL.lifehash.hash(JSON.stringify(data))!==msg.digest)) return;
      }
      if (data===undefined) return;
      look=appearanceOf(msg.appearance,{equipment:checkEquipment({}),away:false});
    } catch { return; }
    const entry=data ? entryFor(data,msg.digest) : generated({handle:name,github:name});
    forget(peer);
    if (!BL.characters.meet(name)) return;
    BL.characters.get(name).github=entry.github;
    BL.characters.replace(entry);
    if (data) remoteLooks.set(data,look);
    peer.data=data;
    peer.rec={id:++serial,body:name,bodyName:name,bodyKind:"ooga",zone:"local",look,
      visualBody:true,visual:new Int16Array(23),drive:new Float64Array(5),label:nameplate(name)};
    if (peer.packet) apply(peer);
  }
  function apply(peer) {
    const a=peer.packet, r=peer.rec;
    r.x=a[0]; r.y=a[1]; r.z=a[2]; r.yaw=a[3];
    r.jet=policy.jetpack ? a[4] : 0;
    r.weapon=policy.weapons==="visitor" ? a[5] : 0;
    r.signature=policy.abilities ? a[6] : 0;
    r.jetFuel=a[7]/100;
    r.visualAt=clock*1000;
    for (let i=0;i<23;i++) r.visual[i]=a[i+8];
    if (!policy.jetpack) r.visual[3]&=~4;
    if (policy.weapons!=="visitor") {
      r.visual[3]&=4;
      r.visual.fill(0,4,17);
    }
    r.pet=policy.pets && !r.look.away && a.length===36 ? r.drive : null;
    if (r.pet) for (let i=0;i<5;i++) r.pet[i]=a[i+31];
    remotes.set(r.id,r);
  }
  function receive(msg,rules) {
    policy=rules;
    if (msg.op==="room") {
      joined=msg.status==="joined";
      for (const [id,peer] of peers) {
        if (joined && msg.players.some(p=>p.id===id && p.handle===peer.handle && id!==msg.self)) continue;
        forget(peer);
        peers.delete(id);
      }
      if (joined) for (const {id,handle} of msg.players) {
        if (id!==msg.self && !peers.has(id)) peers.set(id,{handle});
      }
      publish(true);
      return;
    }
    const peer=peers.get(msg.id);
    if (!peer) return;
    if (msg.op==="peer") profile(peer,msg);
    else if (msg.op==="pose") {
      peer.packet=msg.data;
      if (peer.rec) apply(peer);
    }
  }
  function step(dt,time,rules) {
    clock=time;
    if (rules!==policy) {
      policy=rules;
      for (const peer of peers.values()) if (peer.rec && peer.packet) {
        peer.rec.dressed=null;
        apply(peer);
      }
    }
    publish(false);
    pool.update(dt);
  }
  function dispose() {
    pool.dispose();
    for (const peer of peers.values()) forget(peer);
    peers.clear();
  }
  return {receive,step,dispose,body:id=>pool.body(peers.get(id)?.rec?.id)};
}
