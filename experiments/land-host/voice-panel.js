// Only the trusted chamber handles media. Joining always starts receive-only.
// A fresh socket, visit or account always needs a fresh click.
function landVoicePanel(BL,visit,peers,send) {
  const el=id=>document.getElementById(id);
  const box=el("land-voice"), state=el("land-voice-state"), test=el("land-voice-test");
  const join=el("land-listen"), mic=el("land-mic"), leave=el("land-hang-up");
  const testing=landTestTone && visit.testAudio;
  let radius=Math.min(landVoiceRange,BL.voice?.stats.radius || landVoiceRange);
  function micBlocker() {
    if (!visit.shell) return "";
    if (BL.chatCall.room) return "Leave Ooga Chat to speak nearby.";
    return BL.voice.stats.micWanted && !BL.voice.stats.muted ? "Mute your OBL mic first to speak nearby." : "";
  }
  const limit=visit.accountOnly && !visit.release.roomURL ? landMaxSeats : 8;
  const local={}, slots=new Array(limit).fill(null), next=new Array(limit).fill(null);
  let live=null, last="", notice="", allowed=[];
  function visible(peer) {
    return !BL.characters.visibility?.blocked(peer.handle) && !BL.voice?.mutedLocally(peer.handle);
  }
  function near(peer,now,range) {
    return peer && peer.listening && landInEarshot(local,peer,now,range);
  }
  function display(refresh=false) {
    const s=live;
    if (!refresh) {
      box.toggleAttribute("data-open",!!s);
      join.hidden=!!s;
      leave.hidden=!s;
      mic.hidden=!s?.node;
      mic.textContent=testing ? (s?.source ? "Stop tone" : "Send tone") :
        s?.source ? "Mute mic" : s?.pending ? "Cancel mic" : "Turn mic on";
      mic.setAttribute("aria-pressed",String(!!s?.source));
      test.hidden=!landTestTone;
    }
    let text=notice || (s?.node ? micBlocker() : "");
    if (!text && s) {
      const now=performance.now();
      let count=0;
      for (const peer of slots) if (near(peer,now,radius)) count++;
      text=!s.node ? "Joining voice…" : (s.source ? (testing ? "Sending tone" : "Mic live") : s.pending ? "Waiting for mic" : "Listening")+
        " · "+radius+" m · "+count+" nearby";
    }
    if (state.textContent!==text) {
      state.hidden=!text;
      state.textContent=text;
    }
    if (landTestTone) {
      // Measure the decoded mix before silencing the local test speakers.
      let hz=0;
      if (s?.meter) {
        s.meter.getFloatFrequencyData(s.bins);
        if (s.bins[16]>-48) hz=500;
        else if (s.bins[24]>-48) hz=750;
      }
      const label="Test "+landTestTone+" Hz · "+(hz ? "Receiving "+hz+" Hz" : "Silent");
      if (test.textContent!==label) test.textContent=label;
    }
  }
  function update() {
    if (!live?.node) return;
    const data=JSON.stringify({voice:live.source ? "talk" : "listen",radius,peers:allowed});
    if (data!==last) { last=data; send(data); }
  }
  function mute(s) {
    s.pending=null;
    s.node?.port.postMessage(false);
    s.source?.disconnect();
    s.source=null;
    for (const track of s.stream?.getTracks() || []) track.stop();
    s.stream=null;
    s.tone?.stop();
    s.tone=null;
  }
  function stop(reason="") {
    const s=live;
    live=null;
    if (s) {
      clearInterval(s.timer);
      mute(s);
      if (s.node) {
        s.node.port.close();
        s.node.disconnect();
        send('{"voice":"leave"}');
      }
      s.ctx.close().catch(()=>{});
    }
    last="";
    notice=reason;
    display();
  }
  function exit() { stop(); }
  async function listen() {
    if (live) return;
    notice="";
    let s;
    try {
      const ctx=new AudioContext({sampleRate:16000,latencyHint:"interactive"});
      s=live={ctx};
      display();
      await Promise.all([ctx.resume(),ctx.audioWorklet.addModule("/land-voice.js")]);
      if (live!==s) return;
      const node=s.node=new AudioWorkletNode(ctx,"land-voice",{channelCount:1,channelCountMode:"explicit",
        outputChannelCount:[1],processorOptions:{seats:limit}});
      node.onprocessorerror=()=>{ if (live===s) stop("Voice stopped"); };
      const volume=s.volume=ctx.createGain(), prefs=BL.voice?.stats;
      volume.gain.value=landTestTone ? 0 : prefs ? prefs.receiveLevel*prefs.playersLevel : 1;
      if (landTestTone) {
        s.meter=ctx.createAnalyser();
        s.meter.fftSize=512;
        s.meter.smoothingTimeConstant=0;
        s.bins=new Float32Array(s.meter.frequencyBinCount);
        node.connect(s.meter).connect(volume);
      } else node.connect(volume);
      volume.connect(ctx.destination);
      node.port.onmessage=({data})=>{
        if (live!==s) return;
        if (s.source) {
          const now=performance.now();
          for (const peer of slots) if (near(peer,now,landVoiceRange) && visible(peer)) {
            send(data.buffer);
            break;
          }
        }
        node.port.postMessage({recycle:data},[data.buffer]);
      };
      update();
      s.timer=setInterval(display,250,true);
      display();
      if (!visit.shell) visit.frame.focus();
    } catch (error) {
      if (!s || live===s) stop(landTestTone ? "Voice test · "+error.message : "Voice unavailable in this browser");
    }
  }
  async function toggleMic() {
    const s=live;
    if (!s?.node) return;
    notice="";
    if (s.source || s.pending) mute(s);
    else if (micBlocker()) {
      display();
      return;
    }
    else {
      const request=s.pending={};
      display();
      try {
        let stream;
        if (landTestTone) {
          const dest=s.ctx.createMediaStreamDestination();
          s.tone=s.ctx.createOscillator();
          s.tone.frequency.value=landTestTone;
          s.tone.connect(dest);
          s.tone.start();
          stream=dest.stream;
        } else stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true}});
        if (live!==s || request!==s.pending) {
          for (const track of stream.getTracks()) track.stop();
          return;
        }
        s.stream=stream;
        s.source=s.ctx.createMediaStreamSource(stream);
        stream.getAudioTracks()[0].onended=()=>{
          if (live===s && s.stream===stream) { mute(s); update(); display(); }
        };
        s.source.connect(s.node);
        s.node.port.postMessage(true);
        s.pending=null;
      } catch {
        if (live!==s || request!==s.pending) return;
        mute(s);
        notice="Mic unavailable · Listening";
      }
    }
    update();
    display();
    if (!visit.shell) visit.frame.focus();
  }
  let unsubscribe=null;
  function sharedSettings() {
    const s=live, prefs=BL.voice.stats;
    radius=Math.min(landVoiceRange,prefs.radius || landVoiceRange);
    if (s?.volume && !landTestTone) s.volume.gain.value=prefs.receiveLevel*prefs.playersLevel;
    if ((s?.source || s?.pending) && micBlocker()) mute(s);
    update();
    display();
  }
  function reset() {
    unsubscribe?.();
    unsubscribe=null;
    stop();
    local.feet=null;
    slots.fill(null);
    next.fill(null);
    join.onclick=mic.onclick=leave.onclick=null;
    window.removeEventListener("pagehide",exit);
    box.hidden=true;
  }
  return {
    pose(feet,at) { local.feet=feet; local.at=at; },
    roster(players) {
      if (!players.every(p=>landByte(p.slot,limit-1) && typeof p.listening==="boolean") ||
          new Set(players.map(p=>p.slot)).size!==players.length) { reset(); return; }
      next.fill(null);
      allowed=[];
      for (const p of players) {
        const peer=peers.get(p.id);
        if (!peer || !visible(peer)) continue;
        allowed.push(p.id);
        peer.listening=p.listening;
        next[p.slot]=peer;
      }
      for (let i=0;i<limit;i++) {
        if (slots[i] && (slots[i]!==next[i] || !slots[i].listening)) live?.node?.port.postMessage(i);
        slots[i]=next[i];
      }
      join.onclick=listen;
      mic.onclick=toggleMic;
      leave.onclick=()=>{ exit(); visit.frame.focus(); };
      window.addEventListener("pagehide",exit);
      if (visit.shell && !unsubscribe) {
        const voice=BL.voice.subscribe(sharedSettings), chat=BL.chatCall.subscribe(sharedSettings);
        unsubscribe=()=>{ voice(); chat(); };
      }
      box.hidden=false;
      update();
      display();
    },
    setLevel(id,level) {
      const peer=peers.get(id);
      if (!peer || !(level>=0 && level<=1)) return;
      peer.gain=Math.sqrt(level);
      if (!level && slots.includes(peer)) live?.node?.port.postMessage(slots.indexOf(peer));
    },
    receive(data) {
      if (!live?.node) return;
      const frame=new Uint8Array(data), peer=slots[frame[0]];
      if (!near(peer,performance.now(),radius) || !visible(peer) || peer.gain===0) return;
      // Apply local volume in the square-root encoding. Leave the sender slot intact.
      if (peer.gain<1) for (let i=1;i<frame.length;i++) frame[i]=128+Math.round((frame[i]-128)*peer.gain);
      live.node.port.postMessage(frame,[data]);
    },
    full() { stop("Nearby voice is full. You can keep playing."); },
    reset
  };
}
