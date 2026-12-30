// Drive the actual chamber scripts and mixer offline. The WebSocket and
// AudioWorklet host are fixtures. The roster and audio paths are unchanged.
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const read = file => readFileSync(new URL(file, import.meta.url), "utf8");

test("contract: the Breakwater chamber accepts the expanded roster and mixes its last voice slot", async () => {
  const controls = new Map(), events = [], sent = [];
  const element = id => {
    if (!controls.has(id)) controls.set(id, { setAttribute() {}, toggleAttribute() {} });
    return controls.get(id);
  };
  let socket, Processor, mixer;
  class Socket {
    static OPEN = 1;
    readyState = 1;
    constructor(url, protocols) { socket = this; this.protocols = protocols; }
    send(value) { sent.push(JSON.parse(value)); }
    close() { this.readyState = 3; }
  }
  const audio = { currentFrame: 0, registerProcessor(name, cls) { Processor = cls; },
    AudioWorkletProcessor: class { port = {}; } };
  runInNewContext(read("../player-sdk/land-voice.js"), audio);
  const sandbox = {
    document: { getElementById: element }, window: { addEventListener() {}, removeEventListener() {} },
    location: { origin: "https://fixture.test" }, WebSocket: Socket, URL, AbortController, ArrayBuffer,
    performance, landTestTone: 0, setInterval() {}, clearInterval() {}, setTimeout() {}, clearTimeout() {},
    AudioContext: class {
      audioWorklet = { addModule() {} };
      createGain() { return { gain: {}, connect() {} }; }
      async resume() {}
      async close() {}
    },
    AudioWorkletNode: class {
      constructor(ctx, name, options) {
        mixer = new Processor(options);
        this.port = { postMessage(data) { mixer.port.onmessage({ data }); }, close() {} };
      }
      connect() {}
      disconnect() {}
    }
  };
  const join = runInNewContext([read("../../worker/src/land-wire.js").replaceAll("export ", ""),
    read("./voice-panel.js"), read("./room-client.js"), "joinLandRoom"].join("\n"), sandbox);
  const players = Array.from({ length: 32 }, (_, slot) =>
    ({ id: crypto.randomUUID(), handle: "test" + slot, slot, listening: true }));
  const visit = { release: { id: "breakwater", voice: true }, handle: players[0].handle, accountOnly: true,
    frame: { focus() {} }, publicLook: { away: false, equipment: {} }, port: { postMessage(m) { events.push(m); } } };
  const leave = join({ characters: {} }, visit, async () => ({ code: "fixture", verifier: "fixture" }));
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(socket.protocols.includes("roster.32"));
  const receive = data => socket.onmessage({ data: JSON.stringify(data) });
  const roster = { type: "roster", self: players[0].id, flags: 0, slot: 0, players };
  receive(roster);
  assert.equal(events.at(-1).players.length, 32);
  await element("land-listen").onclick();
  assert.equal(sent.at(-1).peers.length, 31);
  const pose = Array(31).fill(0);
  visit.sendPose(pose);
  receive({ type: "pose", id: players[31].id, data: pose });
  const frame = new Uint8Array(641).fill(220);
  frame[0] = 31;
  socket.onmessage({ data: frame.buffer });
  const samples = new Float32Array(128);
  audio.currentFrame = 1600;
  mixer.process([[]], [[samples]]);
  assert.ok(samples.every(n => n > 0));
  receive({ ...roster, players: players.slice(0, 31) });
  samples.fill(0);
  mixer.process([[]], [[samples]]);
  assert.ok(samples.every(n => n === 0), "vacated voice slots clear buffered samples");
  leave();
  assert.equal(socket.readyState, 3);
});
