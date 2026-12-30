// Local --voice-test only. Exercise a page-owned link independent of the
// proximity socket. No device input, speaker output or external signalling.
let fixtureLink=null;
function demoVoiceLink(button,signal) {
  const label=()=>{ button.textContent=fixtureLink ? "End linked voice test" : "Start linked voice test"; };
  label();
  button.addEventListener("click",async()=>{
    if (fixtureLink) { fixtureLink.stop(); label(); return; }
    const ctx=new AudioContext({sampleRate:16000});
    const channel=new BroadcastChannel("obl-local-link-1");
    const meter=document.createElement("button");
    meter.type="button";
    meter.id="land-linked-test";
    meter.title="End linked voice test";
    meter.textContent="Connecting test voice…";
    document.body.append(meter);
    const state=fixtureLink={stop};
    let timer, node;
    function stop() {
      if (fixtureLink!==state) return;
      fixtureLink=null;
      clearInterval(timer);
      node?.port.close();
      channel.close();
      ctx.close().catch(()=>{});
      meter.remove();
      window.removeEventListener("pagehide",stop);
      label();
    }
    label();
    meter.onclick=stop;
    window.addEventListener("pagehide",stop);
    try {
      await Promise.all([ctx.resume(),ctx.audioWorklet.addModule("/land-voice.js")]);
      if (state!==fixtureLink) return;
      const tone=ctx.createOscillator(), analyser=ctx.createAnalyser(), silence=ctx.createGain();
      silence.gain.value=0;
      analyser.fftSize=512;
      analyser.smoothingTimeConstant=0;
      const bins=new Float32Array(analyser.frequencyBinCount);
      node=new AudioWorkletNode(ctx,"land-voice",{channelCount:1,channelCountMode:"explicit",outputChannelCount:[1]});
      tone.frequency.value=landTestTone;
      tone.connect(node).connect(analyser).connect(silence).connect(ctx.destination);
      node.port.onmessage=({data})=>{
        if (fixtureLink!==state) return;
        channel.postMessage({tone:landTestTone,data});
        node.port.postMessage({recycle:data},[data.buffer]);
      };
      const partner=landTestTone===500 ? 750 : 500;
      channel.onmessage=({data:msg})=>{
        if (msg?.tone===partner && msg.data instanceof Uint8Array && msg.data.length===641 && !msg.data[0])
          node.port.postMessage(msg.data,[msg.data.buffer]);
      };
      tone.start();
      node.port.postMessage(true);
      let heard=0;
      timer=setInterval(()=>{
        analyser.getFloatFrequencyData(bins);
        if (bins[partner/31.25]>-48) heard=performance.now();
        const text=heard && performance.now()-heard<650 ? "Linked · "+partner+" Hz" : "Link test · Waiting";
        if (meter.textContent!==text) meter.textContent=text;
      },200);
    } catch { stop(); button.textContent="Test unavailable"; }
  },{signal});
}
