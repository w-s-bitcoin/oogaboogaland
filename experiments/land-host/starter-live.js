// The starter has one public lens. Only the parent runs Ooga Chat, and only
// the two admitted preview seats share the offline signalling channel.
window.BL.broadcastCamera={
  active:false,detached:false,menu:()=>null,
  publish() { this.active=true; },
  stop() { this.active=false; }
};

function starterLive(visit,{viewer,host,listener},signal) {
  const BL=window.BL;
  const el=id=>document.getElementById(id);
  const box=el("stream"), note=el("stream-note"), form=el("stream-start");
  const start=form.querySelector("button"), title=form.elements.namedItem("title");
  const pause=el("stream-pause"), open=el("stream-viewer");
  const make=(tag,cls,...children)=>{
    const node=document.createElement(tag);
    node.className=cls;
    node.append(...children);
    return node;
  };
  const button=(cls,label)=>make("button",cls,label);
  let seat, owner, adapter, room, pending=false, readyTimer, error="";
  BL.landHost={away:true,get broadcast(){return visit.broadcast;}};
  BL.chatCall={available:()=>!!seat,get room(){return room;}};
  const chats={media:id=>adapter.media(null,id)};
  const controls=BL.chatGameplay.create(chats,pause,make,button,true,signal);
  const capability=BL.chatGameplay.reason();
  title.value=visit.release.id+" with "+host;
  open.onclick=()=>window.open(listener,"_blank","popup,noopener,width=960,height=700");
  pause.onclick=()=>BL.gameplayCapture.pause();

  function show() {
    const safe=BL.gameplayCapture.safe;
    form.hidden=viewer || !!room;
    start.disabled=pending || !safe || !!capability;
    pause.hidden=viewer || room?.chat.gameplay.phase!=="live";
    const text=room ? room.chat.title : error || capability || (viewer ? "Waiting for "+host+" to go live…" :
      pending ? "Starting…" : safe ? "Share gameplay only. Keep both windows visible." : "Waiting for a public game view…");
    if (note.textContent!==text) note.textContent=text;
    clearTimeout(readyTimer);
    if (!viewer && !room && seat && !safe && !capability) readyTimer=setTimeout(show,500);
  }
  function release() {
    const previous=adapter;
    // A disposed host announces the end to watchers. Ignore its own echo.
    adapter=null;
    room=null;
    controls.update(null);
    previous?.dispose();
    pending=false;
  }
  function connect() {
    const channel="obl-starter-"+visit.release.roomURL+"-"+owner;
    const local=landChatFixture(viewer,{channel,changed(entry,gameplay) {
      if (local!==adapter) return;
      if (entry?.zone!=="live") room=null;
      else {
        if (!room) {
          room={id:entry.id,zone:"live",connection:seat};
          if (!viewer) controls.start(entry.id,false,visit.broadcast);
        }
        room.chat={...entry,gameplay};
      }
      controls.update(room,viewer ? "listener" : "host");
      show();
    }})(BL.oogaChatFixtures);
    adapter=local;
  }
  form.onsubmit=async event=>{
    event.preventDefault();
    if (viewer || pending || room || !seat || !BL.gameplayCapture.safe || capability) return;
    if (!title.value.trim()) { title.focus(); return; }
    release();
    connect();
    const current=adapter;
    error="";
    pending=true;
    show();
    try {
      const answer=await current.startChat(null,{zone:"live",title:title.value.trim()});
      if (current!==adapter) return;
      if (!answer.chat) error="Couldn’t start the local chat. Check the title and try again.";
      else visit.frame.focus();
    } catch { if (current===adapter) error="Local chat unavailable. Try again."; }
    finally { if (current===adapter) { pending=false; show(); } }
  };
  return {
    roster(id,peers) {
      const publisher=viewer ? peers.keys().next().value : id;
      box.hidden=false;
      open.hidden=viewer || !!peers.size;
      if (seat===id && owner===publisher) return;
      release();
      seat=id;
      owner=publisher;
      if (!viewer) visit.broadcast=landBroadcast(BL,visit);
      else if (owner) connect();
      show();
    },
    reset() {
      seat=owner=null;
      clearTimeout(readyTimer);
      release();
      box.hidden=true;
    }
  };
}
