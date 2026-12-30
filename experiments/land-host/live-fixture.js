// Two local tabs only. Use Ooga Chat's offline accounts and stage, replacing
// the remote gameplay service with two real WebRTC connections in the host tab.
// No TURN/STUN service, Cloudflare session, device input or account cookies.
// Both ends of the starter are in this browser. Chrome can advertise host
// names that even its own receiver cannot resolve when multicast is unavailable.
function starterLoopbackSDP(sdp) {
  return sdp.replace(/^(a=candidate:\S+ \d+ udp \d+ )\S+\.local(?= \d+ typ host\b)/gim,
    (_,prefix)=>prefix+"127.0.0.1");
}
function landChatFixture(viewer,preview) {
  return fixtures=>{
    const local=sdp=>preview && location.hostname==="127.0.0.1" ? starterLoopbackSDP(sdp) : sdp;
    const adapter=fixtures.create({state:viewer ? "listener" : "contributor",chats:"on"});
    const wire=new BroadcastChannel(preview?.channel || "obl-land-live-test");
    // Chrome needs an active playout sink to decode a received WebRTC
    // track for forwarding. Keep it silent to avoid a local echo.
    const sink=new Audio();
    sink.volume=0;
    let closed=false;
    let input, output, entry, notify, offer, request, token, cancelOffer;
    let gameplay={phase:"paused",muted:false};
    const sample="fixtureChatOak01";
    function update() {
      if (closed) return;
      notify?.();
      if (!viewer) wire.postMessage({entry,gameplay});
      preview?.changed(entry,gameplay);
    }
    function stop() {
      sink.pause();
      sink.srcObject=null;
      input?.close();
      output?.close();
      input=output=null;
      gameplay.phase="paused";
      update();
    }
    async function gather(pc,description) {
      await pc.setLocalDescription(description);
      if (pc.iceGatheringState!=="complete") await new Promise(resolve=>{
        const timer=setTimeout(resolve,1500);
        pc.onicegatheringstatechange=()=>{
          if (pc.iceGatheringState==="complete") { clearTimeout(timer); resolve(); }
        };
      });
      const result=pc.localDescription.toJSON();
      result.sdp=local(result.sdp);
      return result;
    }
    const peer=()=>new RTCPeerConnection({bundlePolicy:"max-bundle",iceServers:[]});
    wire.onmessage=async({data})=>{
      if (viewer) {
        if (data.gameplay) {
          entry=data.entry;
          gameplay=data.gameplay;
          update();
        } else if (data.request===request && offer) offer(data.sdp);
        return;
      }
      if (data.list) return update();
      if (data.watch && input && gameplay.phase==="live") {
        output?.close();
        const pc=output=peer();
        token=data.watch;
        try {
          for (const {track} of input.getReceivers()) pc.addTransceiver(track,{direction:"sendonly"});
          const sdp=await gather(pc,await pc.createOffer());
          if (output===pc) wire.postMessage({sdp,request:token});
        } catch { if (output===pc) pc.close(); }
      } else if (output && data.request===token) {
        if (data.answer) output.setRemoteDescription(data.answer).catch(()=>{});
        else output.close();
      }
    };
    if (viewer) wire.postMessage({list:true});
    function dispose() {
      if (closed) return;
      window.removeEventListener("pagehide",dispose);
      cancelOffer?.();
      if (viewer) wire.postMessage({request});
      else { entry=null; stop(); }
      closed=true;
      wire.close();
      adapter.dispose();
    }
    window.addEventListener("pagehide",dispose,{once:true});
    async function signal({action,sdp,muted,token:key}) {
      if (closed) return {};
      if (viewer) {
        if (action==="watch") {
          cancelOffer?.();
          request=key;
          return new Promise((resolve,reject)=>{
            const clear=()=>{ clearTimeout(timeout); offer=cancelOffer=null; };
            cancelOffer=()=>{ clear(); reject(Error("No local host")); };
            const timeout=setTimeout(cancelOffer,7000);
            offer=sessionDescription=>{ clear(); resolve({sessionDescription}); };
            wire.postMessage({watch:key});
          });
        }
        if (action==="answer") wire.postMessage({request:key,answer:{type:"answer",sdp:local(sdp)}});
        if (action==="close") {
          if (request===key) cancelOffer?.();
          wire.postMessage({request:key});
        }
      } else if (action==="publish") {
        input?.close();
        const pc=input=peer();
        await pc.setRemoteDescription({type:"offer",sdp:local(sdp)});
        if (closed || input!==pc) throw Error("Publication ended");
        const audio=pc.getReceivers().find(r=>r.track.kind==="audio");
        sink.srcObject=new MediaStream([audio.track]);
        sink.play().catch(()=>{ if (input===pc) stop(); });
        return {sessionDescription:await gather(pc,await pc.createAnswer())};
      } else if (action==="ready" && input) {
        gameplay.phase="live";
        update();
      } else if (action==="mute") {
        gameplay.muted=muted;
        update();
      } else if (["pause","close","stop"].includes(action)) {
        if (action==="stop") entry.zone="none";
        stop();
      }
      return {};
    }
    // Keep the normal local voice fixture. Only the chat title, gameplay
    // status and picture/sound negotiation are shared between these tabs.
    return {...adapter,dispose,
      async startChat(boot,body) {
        const answer=await adapter.startChat(boot,body);
        if (!closed && !viewer && answer.chat?.zone==="live") {
          entry={...answer.chat,startedAt:Date.now(),host:{login:"sample-contributor",display:"sample-contributor"},
            speakers:1,listeners:0,open:false};
          gameplay={phase:"paused",muted:false};
          update();
        }
        return answer;
      },
      async chats() { return {chats:entry ? [entry] : []}; },
      async chatPreview(boot,id) {
        const result=await adapter.chatPreview(boot,viewer ? sample : id);
        if (result.chat && entry) Object.assign(result.chat,{id,title:entry.title,zone:entry.zone,gameplay});
        return result;
      },
      audience(boot,sink,id) {
        let chat;
        const show=()=>{
          if (!entry) sink.status("ended");
          else if (chat) sink.message({type:"chat",chat:{...chat,zone:entry.zone,gameplay}});
        };
        notify=show;
        const feed=adapter.audience(boot,{status:sink.status,message(msg) {
          if (msg.chat && entry) msg.chat=chat={...msg.chat,id,title:entry.title,zone:entry.zone,gameplay};
          sink.message(msg);
        }},viewer ? sample : id);
        const dispose=feed.dispose.bind(feed);
        feed.dispose=()=>{
          if (notify===show) notify=null;
          if (!viewer) { entry=null; stop(); }
          dispose();
        };
        return feed;
      },
      media(boot,id) {
        const local=adapter.media(boot,id);
        return {call:(op,body)=>op==="gameplay" ? signal(body) : local.call(op,body)};
      }
    };
  };
}
