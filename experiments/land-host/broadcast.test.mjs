import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
const script=path=>readFileSync(new URL(path,import.meta.url),"utf8");

test("regression: the local starter can reach masked host candidates without multicast",()=>{
  const loopback=runInNewContext(script("live-fixture.js")+"\nstarterLoopbackSDP");
  const host="a=candidate:1 1 udp 12345 browser.local 56231 typ host generation 0";
  const rest="\r\na=candidate:2 1 udp 12345 127.0.0.1 56232 typ host\r\na=mid:video\r\n";
  assert.equal(loopback(host+rest),host.replace("browser.local","127.0.0.1")+rest);
});

test("rule: a private frame withdraws the feed and releases a late WebGL snapshot",async()=>{
  let snap, draws=0, released=0, stops=0;
  const host={document:{hidden:false},performance:{now:()=>100},
    createImageBitmap(){ draws++; return new Promise(resolve=>{snap=resolve;}); }};
  const status=[];
  const seat={postMessage:value=>status.push(value),close(){}};
  const feed=runInNewContext(script("../player-sdk/broadcast.js")+"\noogaBroadcast")(host);
  feed.connect(seat);
  const canvas={width:1280,height:700};
  feed.frame(canvas);
  assert.deepEqual(status,[true]);
  assert.equal(draws,0);
  seat.onmessage({data:false,ports:[{close(){stops++;},postMessage(){assert.fail("private frame");}}]});
  feed.frame(canvas);
  feed.frame(canvas);
  assert.equal(draws,1);
  feed.frame(null);
  snap({close(){released++;}});
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(status,[true,false]);
  assert.equal(stops,1);
  assert.equal(released,1);
  feed.frame(canvas);
  assert.equal(draws,1,"a new public scene cannot restart capture");
  feed.close();
});

test("rule: losing the account, public view or seat stops the publisher and its audio",()=>{
  let port, tick, stopped=0, pauses=0, now=0;
  const gate={hidden:false};
  const BL={chatCall:{available:()=>true,room:{zone:"live"}},net:{state:{me:{id:3}}}};
  const visit={accountOnly:true,account:3,frame:{isConnected:true},port:{postMessage(_,ports){port=ports[0];}}};
  class Channel {
    port1={postMessage(){},close(){}};
    port2=this.port1;
  }
  const create=runInNewContext(script("broadcast.js")+"\nlandBroadcast",{
    window:{},document:gate,MessageChannel:Channel,performance:{now:()=>now},
    setInterval(fn){tick=fn;return 1;},clearInterval(){tick=null;},
    AudioContext:class {
      createMediaStreamDestination(){return {stream:{getAudioTracks:()=>[{stop(){stopped++;}}]}};}
      async close(){}
    }
  });
  const bridge=create(BL,visit);
  const publish=()=>{
    port.onmessage({data:true});
    const sound=bridge.open({pause(){pauses++;sound.close();}});
  };
  assert.equal(bridge.safe,false);
  publish();
  BL.net.state.me.id=4;
  tick();
  assert.equal(pauses,1);
  BL.net.state.me.id=3;
  publish();
  gate.hidden=true;
  tick();
  gate.hidden=false;
  assert.equal(bridge.safe,false);
  publish();
  now+=4000;
  tick();
  assert.equal(pauses,3);
  publish();
  port.onmessage({data:false});
  assert.equal(pauses,4);
  publish();
  bridge.dispose();
  assert.equal(tick,null);
  assert.equal(stopped,5);
  assert.equal(bridge.safe,false);
});
