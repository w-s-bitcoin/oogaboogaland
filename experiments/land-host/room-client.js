// Even the first retry must spread out after a shared outage. Leave
// the managed service's cooldown intact on an explicit overload.
function landRetryDelay(attempt,status) {
  const floor=status===429 || status===503 ? 10000 : 0;
  const base=500*2**attempt;
  return Math.max(floor,base)+Math.random()*Math.min(10000,3*base);
}

// Only the trusted chamber can redeem a fresh, single-use room grant.
// The game receives snapshots, never tickets, sockets or account IDs.
function joinLandRoom(BL,visit,request) {
  const {id,roomURL}=visit.release;
  const endpoint=visit.accountOnly ? "/api/land-travel/" : "/_travel/";
  const url=new URL(endpoint+"room/"+id,location.origin);
  url.protocol=location.protocol==="https:" ? "wss:" : "ws:";
  let stopped=false, socket, timer, heartbeat, controller, attempts=0, joinedAt=0;
  const peers=new Map();
  let digest, joined=false, next=0, pulseNext=0, activated=0, seat=null;
  const voice=visit.release.voice && landVoicePanel(BL,visit,peers,data=>{
    if (!joined || socket.readyState!==WebSocket.OPEN || (typeof data!=="string" && socket.bufferedAmount>4096)) return;
    socket.send(data);
  });
  const duels=visit.release.duels && landDuelPanel(visit,peers,packet=>{
    if (joined && socket.readyState===WebSocket.OPEN && socket.bufferedAmount<8192)
      socket.send(JSON.stringify(packet));
  });
  function send(status,self=null,players=[],slot,flags=0) {
    visit.port.postMessage({op:"room",status,self,players,slot,flags});
  }
  // Resolve only the release the chamber admitted. Never accept body bytes,
  // URLs, equipment or a sender ID from the game.
  async function readBody(handle,hash,signal) {
    if (typeof hash!=="string" || !/^[0-9a-f]{64}$/.test(hash)) return null;
    const reader=BL.characterBaked, baked=BL.characters.get(handle)?.baked;
    let text=baked && JSON.stringify(baked);
    if (!text || BL.lifehash.hash(text)!==hash) {
      const path=visit.accountOnly ? "/api/characters/published/json/" : "/_travel/body/";
      const response=await fetch(path+hash,{signal:AbortSignal.any([signal,AbortSignal.timeout(15000)]),
        credentials:"same-origin",redirect:"error",headers:{accept:"application/json"}});
      if (!response.ok) return null;
      text=await reader.readText(response,reader.LIMITS.bytes);
    }
    const body=JSON.parse(text);
    if (body.character?.handle!==handle || reader.validate(body) || BL.lifehash.hash(JSON.stringify(body))!==hash) return null;
    return new TextEncoder().encode(text);
  }
  async function profile(peer,msg) {
    peer.appearance=msg.appearance;
    if (peer.loading) return;
    let bytes;
    if (!peer.loaded) {
      peer.loading=new AbortController();
      try { bytes=await readBody(peer.handle,msg.digest,peer.loading.signal); }
      catch { bytes=null; }
      if (peers.get(msg.id)!==peer) return;
      peer.loading=null;
      peer.loaded=true;
    }
    if (BL.characters.visibility?.blocked(peer.handle)) return;
    visit.port.postMessage({op:"peer",id:msg.id,appearance:peer.appearance,digest:msg.digest,bytes},
      bytes ? [bytes.buffer] : []);
  }
  visit.sendPose=data=>{
    if (!joined || socket.readyState!==WebSocket.OPEN || socket.bufferedAmount>8192) return;
    const now=performance.now();
    if (now<next || !validLandPose(data)) return;
    next=now+48;
    if (voice) voice.pose(data,now);
    socket.send(JSON.stringify(data));
  };
  visit.sendAction=(self,data)=>{
    if (!joined || self!==seat || socket.readyState!==WebSocket.OPEN || socket.bufferedAmount>8192 ||
        !validLandAction(data)) return;
    if (data.action==="pulse") {
      const now=performance.now();
      if (now<pulseNext) return;
      pulseNext=now+100;
    } else {
      if (activated & (1<<data.key)) return;
      activated|=1<<data.key;
    }
    socket.send(JSON.stringify(data));
  };
  visit.refreshLook=()=>{
    if (stopped || !joined) return;
    if (digest!==visit.publicDigest) {
      clear();
      send("reconnecting");
      connect();
    } else if (socket.readyState===WebSocket.OPEN) socket.send(JSON.stringify(visit.publicLook));
  };
  function forget(id) {
    peers.get(id).loading?.abort();
    peers.delete(id);
  }
  function receivePose(id,data) {
    const peer=peers.get(id);
    if (!peer || !validLandPose(data)) return;
    if (voice) { peer.feet=data; peer.at=performance.now(); }
    visit.port.postMessage({op:"pose",id,data});
  }
  function clear() {
    visit.previewChat?.reset();
    visit.broadcast?.dispose();
    visit.broadcast=null;
    if (voice) voice.reset();
    duels?.reset();
    visit.rosterChanged?.(null);
    joined=false;
    seat=null;
    activated=pulseNext=0;
    for (const key of peers.keys()) forget(key);
    clearTimeout(timer);
    clearInterval(heartbeat);
    controller?.abort();
    if (socket) {
      socket.onclose=socket.onmessage=null;
      socket.close();
      socket=null;
    }
  }
  function dropped(code,status) {
    // An unstable link can admit a player and immediately fail again.
    // Only a sustained visit earns a fresh retry budget.
    if (joined && performance.now()-joinedAt>=20000) attempts=0;
    clear();
    if (stopped) return;
    if ((code===4013 || status===410) && visit.offline) { visit.offline(); return; }
    if (code===4013 || (code>=4001 && code<=4004) ||
        (status>=400 && status<500 && status!==408 && status!==429) || attempts>=5) {
      send(code===4001 ? "replaced" : code===4002 ? "full" : "offline");
      return;
    }
    send("reconnecting");
    timer=setTimeout(connect,landRetryDelay(attempts++,status));
  }
  async function connect() {
    if (stopped) return;
    digest=visit.publicDigest;
    controller=new AbortController();
    const {signal}=controller;
    timer=setTimeout(()=>{ if (!signal.aborted) dropped(); },12000);
    try {
      if (roomURL) socket=new WebSocket(roomURL,"obl.land.v1");
      else {
        const {code,verifier}=await request(signal);
        if (signal.aborted) return;
        const protocols=["obl.land.v1","code."+code,"proof."+verifier];
        if (visit.accountOnly) protocols.push("roster."+landMaxSeats);
        socket=new WebSocket(url,protocols);
      }
      let last=0, nextProof=0, admitted=!roomURL, batches=false;
      async function identify(challenge) {
        const now=performance.now();
        if (!roomURL || now<nextProof || typeof challenge!=="string" || !/^[\w-]{43}$/.test(challenge)) {
          dropped(4004);
          return;
        }
        nextProof=now+30000;
        try {
          const proof=await request(signal,challenge);
          if (signal.aborted) return;
          if (proof.type!=="identity") throw new Error("Visit declined");
          socket.send(JSON.stringify(proof));
          admitted=true;
        } catch { if (!signal.aborted) dropped(4004); }
      }
      if (voice) socket.binaryType="arraybuffer";
      socket.onclose=e=>{ if (!signal.aborted) dropped(e.code); };
      socket.onmessage=e=>{
        if (signal.aborted) return;
        if (joined && voice && e.data instanceof ArrayBuffer && e.data.byteLength===landVoiceBytes) {
          voice.receive(e.data);
          return;
        }
        if (typeof e.data!=="string" || e.data.length>16384) { dropped(4004); return; }
        if (joined && e.data==="pong") { last=Date.now(); return; }
        let msg;
        try { msg=JSON.parse(e.data); } catch { dropped(); return; }
        if (msg?.type==="identify") { identify(msg.challenge); return; }
        if (!admitted) { dropped(4004); return; }
        if (msg?.type==="voice-full" && joined && voice) { voice.full(); return; }
        if (roomURL && joined && msg?.type==="renewed") return;
        if (msg?.type==="duel") {
          if (joined) duels?.receive(msg,seat);
          return;
        }
        if (msg?.type==="pulse") {
          if (peers.has(msg.id) && landByte(msg.key,15) && landByte(msg.value,100))
            visit.port.postMessage({op:"pulse",id:msg.id,key:msg.key,value:msg.value});
          return;
        }
        if (msg?.type==="poses" && batches) {
          if (!Array.isArray(msg.rows) || msg.rows.length>=landMaxSeats) { dropped(4004); return; }
          for (const row of msg.rows)
            if (Array.isArray(row) && row.length===2) receivePose(row[0],row[1]);
          return;
        }
        if (msg?.type==="pose") { receivePose(msg.id,msg.data); return; }
        if (msg?.type==="profile") {
          const peer=peers.get(msg.id);
          if (peer) profile(peer,msg);
          return;
        }
        const limit=visit.accountOnly && !roomURL ? landMaxSeats : 8;
        if (msg?.type!=="roster" || !landByte(msg.flags,65535) || !landByte(msg.slot,limit-1) ||
            !Array.isArray(msg.players) || msg.players.length>limit || (seat && seat!==msg.self) ||
            !msg.players.every(p=>typeof p?.id==="string" && /^[0-9a-f-]{36}$/.test(p.id) &&
              typeof p.handle==="string" && /^[a-z0-9-]{1,39}$/i.test(p.handle) &&
              (!peers.has(p.id) || peers.get(p.id).handle===p.handle)) ||
            new Set(msg.players.map(p=>p.id)).size!==msg.players.length ||
            !msg.players.some(p=>p.id===msg.self && p.handle===visit.handle)) { dropped(); return; }
        const greeting=!joined;
        if (greeting) {
          clearTimeout(timer);
          joinedAt=performance.now();
          next=0;
          heartbeat=setInterval(()=>{
            if (signal.aborted) return;
            if (Date.now()-last>=90000) dropped();
            else if (socket.readyState===WebSocket.OPEN) socket.send("ping");
          },25000);
        }
        last=Date.now();
        for (const key of peers.keys()) if (!msg.players.some(p=>p.id===key)) forget(key);
        for (const {id,handle} of msg.players) {
          if (id!==msg.self && !peers.has(id) && !BL.characters.visibility?.blocked(handle)) peers.set(id,{handle});
        }
        joined=true;
        seat=msg.self;
        // The first roster negotiates delivery per connection. Older
        // services and self-hosted rooms keep the individual pose format.
        if (!batches && visit.accountOnly && !roomURL && msg.poses===1) {
          socket.send('{"poses":1}');
          batches=true;
        }
        if (voice) voice.roster(msg.players);
        activated|=msg.flags;
        send("joined",msg.self,msg.players.filter(p=>p.id===msg.self || peers.has(p.id)).map(({id,handle})=>({id,handle})),msg.slot,msg.flags);
        if (visit.release.stream && visit.shell && !roomURL && !visit.broadcast)
          visit.broadcast=landBroadcast(BL,visit);
        visit.previewChat?.roster(seat,peers);
        duels?.roster();
        visit.rosterChanged?.(peers,voice,duels);
        if (greeting) visit.refreshLook();
      };
    } catch (error) { if (!signal.aborted) dropped(undefined,error?.status); }
  }
  send("joining");
  connect();
  return ()=>{ stopped=true; clear(); visit.sendAction=visit.sendPose=visit.refreshLook=null; };
}
