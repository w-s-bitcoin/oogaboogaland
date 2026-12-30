// One port per admitted seat and one per explicit publication. The chamber
// requests pictures. Only the land knows when its WebGL buffer is complete.
function oogaBroadcast(host, gameSound) {
  let seat=null, live=null, visible=false, last=0, due=0, requested=false;
  function stop() {
    live?.close();
    live=null;
    requested=false;
  }
  function close() {
    stop();
    seat?.close();
    seat=null;
    visible=false;
  }
  function hide() {
    if (visible) seat.postMessage(false);
    visible=false;
    stop();
  }
  function connect(port) {
    close();
    seat=port;
    port.onmessage=event=>{
      if (seat!==port) return;
      stop();
      const channel=event.ports[0];
      if (!channel) return;
      if (!visible) { channel.close(); return; }
      let sound;
      live={close() { channel.close(); sound?.(); },channel};
      channel.onmessage=()=>{ requested=true; };
      requested=true;
      due=0;
      if (event.data && gameSound) {
        try { sound=oogaBroadcastSound(host,gameSound(),channel); }
        catch { /* A browser without audio processing still sends the picture. */ }
      }
    };
  }
  function frame(canvas) {
    if (!seat) return;
    if (!canvas || !canvas.width || !canvas.height || host.document.hidden) return hide();
    const now=host.performance.now();
    if (!visible || now-last>=1000) {
      visible=true;
      last=now;
      seat.postMessage(true);
    }
    if (!requested || now<due) return;
    requested=false;
    due=now+1000/30-1;
    const active=live;
    const scale=Math.min(1,1280/Math.max(canvas.width,canvas.height),720/Math.min(canvas.width,canvas.height));
    try {
      host.createImageBitmap(canvas,{resizeWidth:Math.max(1,Math.round(canvas.width*scale)),
        resizeHeight:Math.max(1,Math.round(canvas.height*scale)),resizeQuality:"low"}).then(bitmap=>{
        if (active!==live) { bitmap.close(); return; }
        try { active.channel.postMessage(bitmap,[bitmap]); }
        catch { bitmap.close(); hide(); }
      },()=>{ if (active===live) hide(); });
    } catch { hide(); }
  }
  return {connect,frame,close};
}

// WebCodecs AudioData cannot cross the sandbox's agent cluster. Send only
// mono PCM over a backpressured stream. Never capture a speaker or device.
function oogaBroadcastSound(host,node,channel) {
  if (!node || !host.MediaStreamTrackProcessor || !host.AudioData) return;
  const output=node.context.createMediaStreamDestination();
  output.channelCount=1;
  const track=output.stream.getAudioTracks()[0];
  let connected=false;
  function close() {
    if (connected) node.disconnect(output);
    track.stop();
  }
  try {
    const source=new host.MediaStreamTrackProcessor({track,maxBufferSize:2});
    const readable=source.readable.pipeThrough(new host.TransformStream({
      transform(frame,controller) {
        try {
          const samples=new Float32Array(frame.numberOfFrames);
          frame.copyTo(samples,{planeIndex:0,format:"f32-planar"});
          controller.enqueue({samples,rate:frame.sampleRate});
        } finally { frame.close(); }
      }
    }));
    node.connect(output);
    connected=true;
    channel.postMessage(readable,[readable]);
    return close;
  } catch { close(); }
}
