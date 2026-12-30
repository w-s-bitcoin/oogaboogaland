// Only the trusted chamber creates the seat port. The game never gets
// signalling, chat IDs, the host's stream, or any track from the island.
function landBroadcast(BL,visit) {
  const {port1:seat,port2}=new MessageChannel();
  let publicAt=-Infinity, current=null, closed=false;
  const safe=()=>!closed && !visit.leaving && !document.hidden && visit.frame.isConnected &&
    performance.now()-publicAt<3500 && BL.chatCall.available() &&
    (!visit.accountOnly || BL.net.state.me?.id===visit.account);
  function pause() {
    publicAt=-Infinity;
    current?.capture.pause();
  }
  seat.onmessage=({data})=>{
    if (data===true && !document.hidden) publicAt=performance.now();
    else pause();
  };
  seat.onmessageerror=pause;
  visit.port.postMessage({op:"broadcast"},[port2]);
  function open(capture) {
    if (!safe() || current || BL.chatCall.room?.zone!=="live") throw Error("Gameplay paused");
    const {port1:channel,port2}=new MessageChannel();
    let track, speaker, writer, reader, timer;
    let last=performance.now();
    const active=current={capture,close};
    function close() {
      if (active!==current) return;
      current=null;
      clearInterval(timer);
      channel.close();
      seat.postMessage(false);
      reader?.cancel().catch(()=>{});
      writer?.abort().catch(()=>{});
      track?.stop();
      speaker?.close().catch(()=>{});
    }
    async function sound(stream) {
      reader=stream.getReader();
      let stamp=0;
      try {
        while (active===current) {
          const {value,done}=await reader.read();
          if (done || active!==current) return;
          const {samples,rate}=value;
          if (!safe() || !Number.isInteger(rate) || rate<8000 || rate>96000 ||
              !(samples instanceof Float32Array) || !samples.length || samples.length>rate/10) return pause();
          for (let i=0;i<samples.length;i++)
            samples[i]=Math.max(-1,Math.min(1,samples[i] || 0));
          // Own the media clock. A land cannot provide an arbitrary timestamp.
          stamp=Math.max(stamp,Math.round(performance.now()*1000));
          const frame=new AudioData({format:"f32-planar",numberOfChannels:1,numberOfFrames:samples.length,
            sampleRate:rate,timestamp:stamp,data:samples,transfer:[samples.buffer]});
          stamp+=frame.duration;
          try { await writer.write(frame); }
          finally { frame.close(); }
        }
      } catch { if (active===current) pause(); }
    }
    channel.onmessage=({data})=>{
      if (data instanceof ImageBitmap) {
        try {
          if (active!==current) return;
          if (!safe() || !data.width || !data.height || Math.max(data.width,data.height)>1280 ||
              Math.min(data.width,data.height)>720) return pause();
          capture.beginFrame();
          if (capture.due()) {
            last=performance.now();
            capture.draw(data,0,null);
          }
          if (active===current) channel.postMessage(true);
        } finally { data.close(); }
      } else if (active===current && writer && !reader && data instanceof ReadableStream) sound(data);
      else if (active===current) pause();
    };
    channel.onmessageerror=pause;
    try {
      if (window.MediaStreamTrackGenerator && window.AudioData && window.MediaStreamTrackProcessor) {
        track=new MediaStreamTrackGenerator({kind:"audio"});
        writer=track.writable.getWriter();
      } else {
        // The shared Go Live protocol always negotiates two tracks.
        speaker=new AudioContext();
        track=speaker.createMediaStreamDestination().stream.getAudioTracks()[0];
      }
      seat.postMessage(!!writer,[port2]);
      timer=setInterval(()=>{
        if (!safe() || performance.now()-last>3500) pause();
      },500);
      return {track,close};
    } catch (error) { close(); throw error; }
  }
  return {
    get safe() { return safe(); }, open,
    dispose() {
      closed=true;
      pause();
      seat.close();
    }
  };
}
