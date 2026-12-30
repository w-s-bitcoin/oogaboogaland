// Only the trusted chamber can redeem a fresh, single-use room grant.
// The game receives snapshots, never tickets, sockets or account IDs.
function joinLandRoom(BL,visit,request) {
  const {id}=visit.release;
  const endpoint=visit.accountOnly ? "/api/land-travel/" : "/_travel/";
  const url=new URL(endpoint+"room/"+id,location.origin);
  url.protocol=location.protocol==="https:" ? "wss:" : "ws:";
  let stopped=false, socket, timer, heartbeat, controller, attempts=0;
  const peers=new Map();
  let digest, joined=false, next=0, pulseNext=0, activated=0, seat=null;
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
    if (!/^[0-9a-f]{64}$/.test(hash)) return null;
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
  function clear() {
    duels?.reset();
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
  function dropped(code) {
    clear();
    if (stopped) return;
    if (code===4001 || code===4002 || code===4004 || ++attempts>4) {
      send(code===4001 ? "replaced" : code===4002 ? "full" : "offline");
      return;
    }
    send("reconnecting");
    timer=setTimeout(connect,1000*2**(attempts-1));
  }
  async function connect() {
    digest=visit.publicDigest;
    controller=new AbortController();
    const {signal}=controller;
    timer=setTimeout(()=>dropped(),12000);
    try {
      const {code,verifier}=await request(signal);
      if (signal.aborted) return;
      socket=new WebSocket(url,["obl.land.v1","code."+code,"proof."+verifier]);
      let last=0;
      socket.onclose=e=>dropped(e.code);
      socket.onmessage=e=>{
        if (e.data==="pong") { last=Date.now(); return; }
        let msg;
        try { msg=JSON.parse(e.data); } catch { dropped(); return; }
        if (msg?.type==="duel") {
          if (joined) duels?.receive(msg,seat);
          return;
        }
        if (msg?.type==="pulse") {
          if (peers.has(msg.id) && landByte(msg.key,15) && landByte(msg.value,100))
            visit.port.postMessage({op:"pulse",id:msg.id,key:msg.key,value:msg.value});
          return;
        }
        if (msg?.type==="pose" || msg?.type==="profile") {
          const peer=peers.get(msg.id);
          if (!peer) return;
          if (msg.type==="profile") profile(peer,msg);
          else if (validLandPose(msg.data)) visit.port.postMessage({op:"pose",id:msg.id,data:msg.data});
          return;
        }
        if (msg?.type!=="roster" || !landByte(msg.flags,65535) || !Array.isArray(msg.players) || msg.players.length>8 ||
            !msg.players.some(p=>p.id===msg.self && p.handle===visit.handle)) { dropped(); return; }
        if (!last) {
          clearTimeout(timer);
          heartbeat=setInterval(()=>{
            if (Date.now()-last>=90000) dropped();
            else if (socket.readyState===WebSocket.OPEN) socket.send("ping");
          },25000);
        }
        last=Date.now();
        attempts=0;
        for (const key of peers.keys()) if (!msg.players.some(p=>p.id===key)) forget(key);
        for (const {id,handle} of msg.players) {
          if (id!==msg.self && !peers.has(id) && !BL.characters.visibility?.blocked(handle)) peers.set(id,{handle});
        }
        joined=true;
        seat=msg.self;
        activated|=msg.flags;
        next=0;
        send("joined",msg.self,msg.players.filter(p=>p.id===msg.self || peers.has(p.id)).map(({id,handle})=>({id,handle})),msg.slot,msg.flags);
        duels?.roster();
        visit.refreshLook();
      };
    } catch { if (!signal.aborted) dropped(); }
  }
  send("joining");
  connect();
  return ()=>{ stopped=true; clear(); visit.sendAction=visit.sendPose=visit.refreshLook=null; };
}
