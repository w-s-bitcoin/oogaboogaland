// Trusted loopback host. No chamber credentials or room proofs enter the game.
const landPreview=document.body.dataset.preview && JSON.parse(atob(document.body.dataset.preview));
const landTestTone=landPreview?.tone || 0;
(() => {
  "use strict";
  const frame=document.querySelector("iframe"), status=document.querySelector("[role=status]");
  const src=new URL(frame.dataset.src), id=src.hostname.split(".")[0];
  const panel=document.querySelector("main"), controller=new AbortController();
  const info=landPreview;
  const client=info && landTravelClient({id,origin:src.origin,file:src.pathname.slice(1),path:info.path},
    info.prefix,"same-origin",controller);
  const appearance={equipment:{},away:false};
  const visit={frame,release:{id,roomURL:info?.roomURL,voice:info?.voice,duels:info?.duels},
    testAudio:!!landTestTone,publicLook:appearance,publicDigest:null};
  let port,timer,arrival,shared=false,disconnect;
  function finish(message) {
    if (controller.signal.aborted) return;
    controller.abort();
    clearTimeout(timer);
    disconnect?.();
    port?.close();
    frame.remove();
    status.textContent=message;
    status.hidden=false;
  }
  const failed=()=>finish("Couldn’t start the land. Check game.js and the browser console, then refresh.");
  async function enter(guest,join) {
    panel.hidden=true;
    status.hidden=false;
    status.textContent=guest ? "Arriving as Guest…" : "Checking your test account…";
    timer=setTimeout(failed,15000);
    if (guest) arrival={mode:"guest",id};
    else {
      try {
        const grant=await client.grant("request",null);
        const who=await client.post("exchange",grant);
        if (who.mode!=="account" || who.id!==id || who.handle!==info.handle || who.revision!==null || !who.subject)
          throw Error("Visitor changed");
        // A test visitor is never represented to a builder as a live OBL account.
        arrival={...who,mode:"local"};
        shared=join;
      } catch { return finish("Visit declined. Refresh to try again or play as Guest."); }
    }
    visit.handle=arrival.handle || "Guest";
    frame.src=src.href;
  }
  window.addEventListener("message",event=>{
    if (!arrival || port || event.source!==frame.contentWindow || event.origin!=="null" ||
        event.data!=="ooga.land.1" || event.ports.length!==1) return;
    port=visit.port=event.ports[0];
    port.onmessage=({data})=>{
      if (data?.op==="failed") return failed();
      if (data?.op==="return") return finish("Visit ended. Refresh to play again.");
      if (data?.op==="pose") return visit.sendPose?.(data.data);
      if (data?.op==="action") return visit.sendAction?.(data.self,data.data);
      if (data?.op==="duel-attack") return visit.attack?.(data.id,data.input);
      if (data?.op==="select-player") return visit.selectPlayer?.(data.id);
      if (data?.op==="applied" && data.sequence===1 && !status.hidden) {
        clearTimeout(timer);
        status.hidden=true;
        if (shared) {
          const BL={characters:{get:()=>null}};
          if (info.voice || info.duels) starterPlayerPanel(visit);
          if (info.stream) visit.previewChat=starterLive(visit,info.stream,controller.signal);
          disconnect=joinLandRoom(BL,visit,(signal,challenge)=>client.post("room-identity",
            {challenge,revision:null,audience:info.roomURL},signal));
        }
      }
    };
    // Focus the frame first. Once the SDK focuses its canvas, leave keyboard input there.
    frame.focus();
    port.postMessage({op:"look",entry:{width:innerWidth,height:innerHeight,arrival},
      packet:{sequence:1,bytes:null,defaultOoga:{handle:visit.handle,github:visit.handle.toLowerCase()},appearance}});
  });
  window.addEventListener("resize",()=>port?.postMessage({op:"resize",width:innerWidth,height:innerHeight}));
  window.addEventListener("pagehide",()=>finish("Visit ended. Refresh to play again."),{once:true});
  if (!info) enter(true,false);
  else {
    status.hidden=true;
    panel.hidden=false;
    panel.querySelector("h1").textContent="Visit as "+info.handle;
    const note=panel.querySelector("p");
    if (info.stream) note.textContent+=info.stream.viewer ?
      " Watch "+info.stream.host+"’s gameplay in Ooga Chat on this machine." :
      " Go Live shares the game canvas with the second player on this machine. Your menus, microphone and desktop stay out of the stream.";
    if (info.voice) note.textContent+=landTestTone ? " Voice test uses silent tones. Microphone access is disabled." :
      " Voice is optional. Join to listen, then turn on your mic to speak to nearby players.";
    if (info.duels) note.textContent+=" Select a nearby player to offer a duel on "+info.duels.name+". Both players must agree.";
    panel.addEventListener("click",event=>{
      if (event.target.tagName!=="BUTTON" || panel.hidden) return;
      enter(event.target.id==="guest",event.target.id==="join");
    });
  }
})();
