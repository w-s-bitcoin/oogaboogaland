// Guest-only local host. OBL handles real visits, consent and identity at the chamber.
(() => {
  "use strict";
  const frame=document.querySelector("iframe"), status=document.querySelector("[role=status]");
  const id=new URL(frame.dataset.src).hostname.split(".")[0];
  let port;
  function finish(message) {
    clearTimeout(timer);
    port?.close();
    frame.remove();
    status.textContent=message;
    status.hidden=false;
  }
  const failed=()=>finish("Couldn’t start the land. Check game.js and the browser console, then refresh.");
  const timer=setTimeout(failed,15000);
  window.addEventListener("message",event=>{
    if (port || event.source!==frame.contentWindow || event.origin!=="null" ||
        event.data!=="ooga.land.1" || event.ports.length!==1) return;
    port=event.ports[0];
    port.onmessage=({data})=>{
      if (data?.op==="failed") failed();
      if (data?.op==="return") finish("Visit ended. Refresh to play again.");
      if (data?.op==="applied" && data.sequence===1) {
        clearTimeout(timer);
        status.hidden=true;
      }
    };
    // Focus the frame first. Once the SDK focuses its canvas, leave keyboard input there.
    frame.focus();
    port.postMessage({op:"look",entry:{width:innerWidth,height:innerHeight,arrival:{mode:"guest",id}},
      packet:{sequence:1,bytes:null,defaultOoga:{handle:"Guest",github:"guest"},appearance:{}}});
  });
  window.addEventListener("resize",()=>port?.postMessage({op:"resize",width:innerWidth,height:innerHeight}));
  frame.src=frame.dataset.src;
})();
