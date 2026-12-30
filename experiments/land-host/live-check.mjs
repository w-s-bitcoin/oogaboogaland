// Playthrough: a shared Breakwater visit publishes real tracks to a second
// visitor. Use only a disposable browser on the loopback --live-test server.
import assert from "node:assert/strict";
import { launch } from "../../test/browser.mjs";
import { writeFileSync } from "node:fs";
const port=Number(process.argv[2] || 8234);
if (!Number.isInteger(port) || port<1024 || port>65534) throw Error("Choose a local preview port");
const url="http://127.0.0.1:"+port;
const lab="untracked/breakwater/";
const b=await launch({w:1200,h:730,perf:true});
const host="window", viewer="window.playerTwo";
const run=(page,expr)=>b.evaluate("((w,d,BL,q)=>("+expr+"))("+page+","+page+".document,"+page+".BL,s=>"+page+".document.querySelector(s))");
const until=async(page,expression,ms=14000)=>{
  const limit=Date.now()+ms;
  while (Date.now()<limit) {
    if (await run(page,expression)) return;
    await b.sleep(160);
  }
  throw Error("Waiting for "+page+" "+expression);
};
const click=async(page,selector)=>{
  const el="q("+JSON.stringify(selector)+")";
  await until(page,el+"?.offsetWidth && !"+el+".disabled");
  const press=await b.send("Runtime.evaluate",{userGesture:true,
    expression:page+".document.querySelector("+JSON.stringify(selector)+").click()"});
  if (press.result?.exceptionDetails) throw Error("Could not press "+selector);
  await b.sleep(220);
};
const open=async page=>{
  await click(page,"#rail-menu");
  await click(page,'[data-panel-name="cloud"]');
};
const report=page=>run(page,`({
  url:w.location.pathname,visible:!d.hidden,ready:BL?.gameplayCapture?.safe,room:BL?.chatCall?.stats,
  session:BL?.chatCall?.room?.chat?.gameplay,notice:q("#land-notice")?.textContent,why:q(".hc-start [role=alert]")?.textContent,
  controls:[...d.querySelectorAll(".hc-gameplay button,#rail button")].filter(x=>x.offsetWidth).map(x=>x.title||x.textContent),
  status:q(".hc-live-controls .help")?.textContent,viewer:q(".hc-screen-note p")?.textContent
})`);
const playing='q(".hc-picture")?.videoWidth>0 && q(".hc-picture").getVideoPlaybackQuality().totalVideoFrames>4';
try {
  await b.open(url+"/x/breakwater");
  await until(host,'BL?.chatCall?.fixture && q("#land-consent")?.open',35000);
  await b.focus(true);
  await b.send("Runtime.evaluate",{expression:'window.playerTwo=window.open("'+url+'/second/x/breakwater","viewer","popup,width=1080,height=680");void 0',userGesture:true});
  await until(viewer,'BL?.chatCall?.fixture && q("#land-consent")?.open',35000);
  for (const page of [host,viewer]) {
    assert.equal(await run(page,'BL.gameplayCapture.safe'),false);
    await click(page,"#land-shared");
    await click(page,"#land-mine");
    await until(page,'BL.gameplayCapture.safe',35000);
  }
  console.log("Both Oogas admitted",await run(host,'[typeof w.MediaStreamTrackProcessor,typeof w.MediaStreamTrackGenerator]'));
  await open(host);
  await click(host,".hc-chats-head .foot-primary");
  await click(host,'.hc-zone-card[data-zone="live"]');
  await run(host,'q(".hc-start-title").value="Breakwater from the pier"');
  await click(host,'.hc-start button[type="submit"]');
  await until(host,'BL.chatCall.room?.chat?.gameplay?.phase==="live" && BL.broadcastCamera.active');
  console.log("On air");
  await open(viewer);
  await click(viewer,".hc-chat-row");
  await click(viewer,".hc-join-listener");
  await until(viewer,'q(".hc-gameplay")?.offsetWidth');
  assert.equal(await run(viewer,'!!q(".hc-picture")'),false);
  await click(viewer,'[aria-label="Watch gameplay"]');
  await until(viewer,playing,24000);
  const picture=()=>run(viewer,`(()=>{
    const v=q(".hc-picture"), c=d.createElement("canvas");
    c.width=v.videoWidth; c.height=v.videoHeight;
    c.getContext("2d").drawImage(v,0,0);
    return {size:[c.width,c.height],frame:v.getVideoPlaybackQuality().totalVideoFrames,
      tracks:v.srcObject.getTracks().map(t=>t.kind).sort(),png:c.toDataURL()};
  })()`);
  const first=await picture();
  assert.deepEqual(first.tracks,["audio","video"]);
  writeFileSync(lab+"watch-breakwater.png",Buffer.from(first.png.split(",")[1],"base64"));
  console.log("Watching",first.size,first.tracks);
  await b.screenshot(lab+"host-breakwater.png");
  await run(viewer,`(()=>{
    const track=q(".hc-picture").srcObject.getAudioTracks()[0];
    const reader=w.meter=new w.MediaStreamTrackProcessor({track}).readable.getReader();
    w.peak=0;
    (async()=>{
      while (true) {
        const {value,done}=await reader.read();
        if (done) break;
        const data=new Float32Array(value.numberOfFrames);
        value.copyTo(data,{planeIndex:0,format:"f32-planar"});
        value.close();
        for(const x of data) w.peak=Math.max(w.peak,Math.abs(x));
      }
    })();
  })()`);
  // The pier action walks on the first press, then hits the bell on release.
  const y=await b.evaluate("innerHeight-88");
  await b.click(600,y);
  await b.sleep(6400);
  await b.click(600,y);
  await b.sleep(2300);
  await b.screenshot(lab+"bell-breakwater.png");
  const second=await picture();
  assert.ok(second.frame>first.frame && second.png!==first.png);
  const peak=await run(viewer,'w.peak');
  console.log("Frames advanced",first.frame,second.frame,"game audio peak",peak);
  assert.ok(peak>.001,"The decoded game track should carry the bell");
  await run(viewer,'w.meter.cancel()');
  await click(host,".hc-gameplay .hc-sound");
  await until(viewer,'q(".hc-picture").muted && BL.chatCall.room.chat.gameplay.muted');
  await click(host,".hc-gameplay .hc-sound");
  await until(viewer,'!BL.chatCall.room.chat.gameplay.muted');
  await click(host,"#land-back");
  await until(viewer,'!q(".hc-picture") && BL.chatCall.room?.chat?.gameplay?.phase==="paused"');
  assert.equal(await run(host,'BL.broadcastCamera.active || BL.landHost.away'),false);
  assert.equal(await run(viewer,'BL.landHost.away'),true);
  console.log("Mute, unmute and room exit paused the feed and preserved chat");
  await click(host,'[aria-label="Stop gameplay"]');
  await until(viewer,'BL.chatCall.room?.zone==="none"');
  console.log("Stopped, both tabs still in Ooga Chat");
  assert.equal(await run(host,'BL.chatCall.room.zone'),"none");
  await click(viewer,"#land-back");
  await until(viewer,'!BL.landHost.away');
  assert.deepEqual(b.logs,[]);
} catch (error) {
  for (const page of [host,viewer]) console.error(page,await report(page).catch(e=>e.message));
  console.error(b.logs.slice(0,6));
  await b.screenshot(lab+"live-diagnostic.png").catch(()=>{});
  throw error;
} finally { await b.close(); }
