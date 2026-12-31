// Drive the actual chamber scripts and mixer offline. The WebSocket and
// AudioWorklet host are fixtures. The roster and audio paths are unchanged.
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { LandRoster } from "../../worker/src/land-room.js";
import { LandViews } from "../../worker/src/land-views.js";

const read = file => readFileSync(new URL(file, import.meta.url), "utf8");

test("contract: the Breakwater chamber accepts the expanded roster and mixes its last voice slot", async () => {
  const controls = new Map(), events = [], sent = [];
  const element = id => {
    if (!controls.has(id)) controls.set(id, { setAttribute() {}, toggleAttribute() {} });
    return controls.get(id);
  };
  let socket, Processor, mixer, retry, stopped = 0;
  const track = { stop() { stopped++; } };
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
  const body = JSON.stringify({ character: { handle: "test31" } }), digest = "b".repeat(64);
  let downloads = 0;
  const sandbox = {
    AbortSignal, TextEncoder,
    fetch: async url => {
      assert.equal(url, "/api/characters/published/json/" + digest);
      return { ok: ++downloads > 1, text: body };
    },
    document: { getElementById: element }, window: { addEventListener() {}, removeEventListener() {} },
    location: { origin: "https://fixture.test" }, WebSocket: Socket, URL, AbortController, ArrayBuffer,
    performance, landTestTone: 0, setInterval() {}, clearInterval() {},
    setTimeout(fn) { retry = fn; return fn; }, clearTimeout(fn) { if (retry === fn) retry = null; },
    navigator: { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [track], getAudioTracks: () => [track] }) } },
    AudioContext: class {
      createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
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
    read("./voice-panel.js"), read("../../worker/src/land/peer.js"), read("./room-client.js"), "joinLandRoom"].join("\n"), sandbox);
  const players = Array.from({ length: 32 }, (_, slot) =>
    ({ id: crypto.randomUUID(), handle: "test" + slot, slot, listening: true }));
  const visit = { release: { id: "breakwater", voice: true }, handle: players[0].handle, accountOnly: true,
    frame: { focus() {} }, publicLook: { away: false, equipment: {} }, port: { postMessage(m) { events.push(m); } } };
  const leave = join({ characters: { get() {} }, characterBaked: {
    LIMITS: { bytes: 5000 }, validate: () => false, readText: async res => res.text
  }, lifehash: { hash: s => s === body ? digest : "" } }, visit, async () => ({ code: "fixture", verifier: "fixture" }));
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
  assert.equal(events.at(-1).id, players[31].id);
  assert.ok(!sent.some(m => m.poses), "ordinary rooms get no new control messages");
  receive({ ...roster, poses: 1 });
  receive({ ...roster, poses: 1 });
  assert.equal(sent.filter(m => m.poses === 1).length, 1);
  assert.equal(sent.filter(m => m.equipment).length, 1, "roster churn does not republish every appearance");
  // A lost body fetch must recover without another publication. A gear
  // update during backoff changes the look, without duplicating the fetch.
  const profile = { type: "profile", id: players[31].id, digest, appearance: { away: false } };
  receive(profile);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(events.at(-1).bytes, null);
  receive({ ...profile, appearance: { away: true } });
  assert.equal(downloads, 1);
  await retry();
  assert.equal(downloads, 2);
  assert.equal(new TextDecoder().decode(events.at(-1).bytes), body);
  assert.equal(events.at(-1).appearance.away, true);
  receive(profile);
  assert.equal(downloads, 2);
  assert.equal(events.at(-1).bytes, undefined);
  const before = events.length;
  receive({ type: "poses", rows: [[players[0].id, pose], [players[1].id, [1]],
    [players[2].id, pose], [players[31].id, pose]] });
  assert.deepEqual(events.slice(before).map(m => m.id), [players[2].id, players[31].id]);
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
  const count = events.length;
  receive({ type: "poses", rows: [[players[31].id, pose]] });
  assert.equal(events.length, count, "a late batch cannot resurrect a departed player");
  await element("land-mic").onclick();
  assert.equal(sent.at(-1).voice, "talk");
  const old = socket.onclose;
  old({ code: 4012 });
  assert.equal(stopped, 1);
  await retry();
  const after = sent.length;
  receive(roster);
  old({ code: 4012 });
  assert.equal(events.at(-1).status, "joined", "stale close cannot evict a new seat");
  assert.ok(!sent.slice(after).some(m => m.voice), "a new link needs new voice consent");
  for (let i = 0; i < 4; i++) {
    socket.onclose({ code: 4012 });
    await retry();
    receive(roster);
  }
  socket.onclose({ code: 4012 });
  assert.equal(events.at(-1).status, "offline", "brief greetings cannot reset the retry budget");
  assert.equal(retry, null);
  leave();
  assert.equal(socket.readyState, 3);
});

test("rule: Breakwater recovery respects cooldown, lost authorization and leaving during backoff", async () => {
  let timer, attempts = 0;
  const sandbox = { location: new URL("https://fixture.test"), URL, AbortController, performance,
    clearInterval() {}, setTimeout(fn, ms) { return timer = { fn, ms }; },
    clearTimeout(id) { if (id === timer) timer = null; } };
  const join = runInNewContext(read("./room-client.js") + "\njoinLandRoom", sandbox);
  for (const status of [401,403,410,429,503]) {
    let state;
    const visit = { release: { id: "breakwater" }, accountOnly: true, port: { postMessage(m) { state = m.status; } } };
    const leave = join({}, visit, async () => { attempts++; throw Object.assign(Error(), { status }); });
    await new Promise(resolve => setImmediate(resolve));
    if (status === 429 || status === 503) {
      assert.equal(state, "reconnecting");
      assert.ok(timer.ms >= 10000 && timer.ms < 12000);
      const stale = timer.fn;
      leave();
      await stale();
    } else {
      assert.equal(state, "offline");
      leave();
    }
    assert.equal(timer, null);
  }
  assert.equal(attempts, 5);
});

test("contract: mixed Breakwater chambers prioritize near players and duels and deliver a distant stop", t => {
  const room = new LandRoster({ name: "Pier", x: [-30,30], z: [-30,30], floor: 0 });
  const views = new LandViews(4);
  t.after(() => views.clear());
  const start = Date.now();
  room.operations = { homes: { views, scale: { seats: 4 } }, permitSend: () => true };
  function join(owner) {
    const ws = { log: [], send(wire) { this.log.push(JSON.parse(wire)); } };
    ws.seat = room.join(ws, { owner, handle: "test"+owner }, start);
    return ws;
  }
  const a = join(1), near = join(2), rival = join(3), far = join(4);
  const move = (p, x, ms) => {
    const data = Array(31).fill(0);
    data[0] = x;
    room.message(p, JSON.stringify(data), start+ms);
  };
  const flush = ms => {
    views.flush(room, start+ms);
    return a.log.splice(0).flatMap(m => m.rows || []).map(([id,data]) => [id,data[0]]);
  };
  assert.equal(a.log.at(-1).poses, 1);
  room.message(a, '{"poses":1}', start);
  move(a, 0, 0);
  move(near, 1, 0);
  move(rival, 21, 0);
  move(far, 110, 0);
  assert.equal(flush(12).length, 3);
  assert.equal(near.log.filter(m => m.type === "pose").length, 3, "older chamber still gets single poses");
  assert.ok(!near.log.some(m => m.rows));
  move(near, 2, 50);
  move(rival, 22, 50);
  move(far, 111, 50);
  assert.deepEqual(flush(62), [[near.seat.id, 2]]);
  room.message(a, JSON.stringify({ duel: "challenge", id: rival.seat.id }), start+70);
  const invite = rival.log.at(-1);
  assert.equal(invite.phase, "invited");
  room.message(rival, JSON.stringify({ duel: "accept", id: invite.id }), start+71);
  move(rival, 23, 100);
  move(far, 112, 100);
  assert.deepEqual(flush(112), [[rival.seat.id, 23]], "opponent promoted across distance bands");
  assert.equal(views.due, start+512);
  assert.deepEqual(flush(512), [[far.seat.id, 112]], "send the final position even when inputs stop");
  assert.equal(views.due, Infinity);
  move(far, 3, 550);
  assert.deepEqual(flush(562), [[far.seat.id, 3]], "approaching avatar immediately returns to full rate");
  move(far, 115, 600);
  room.leave(far);
  const replacement = join(5);
  assert.equal(replacement.seat.slot, far.seat.slot);
  move(replacement, 116, 650);
  assert.deepEqual(flush(662), [[replacement.seat.id, 116]]);
  room.leave(a);
  assert.equal(views.listeners.size, 0);
  assert.equal(views.due, Infinity);
});

test("rule: crowded views split long pet poses and keep an opponent ahead of closer bystanders", t => {
  const views = new LandViews(128), now = Date.now(), packets = [];
  t.after(() => views.clear());
  const seats = Array.from({ length: 128 }, (_, slot) => ({ id: crypto.randomUUID(), slot }));
  const ws = {}, listener = seats[0], rival = seats.at(-1);
  listener.match = { peer: rival.id };
  const room = { seats: new Map([[ws, listener]]), send(target, wire) {
    assert.equal(target, ws);
    assert.ok(wire.length <= 16384);
    packets.push(JSON.parse(wire).rows);
  } };
  views.enable(ws);
  const wave = ms => {
    for (const seat of seats) {
      const pose = Array(36).fill(0);
      pose[0] = seat.slot / 17;
      pose[3] = ms / 1000;
      pose[31] = pose[0] + Math.PI;
      pose[33] = Math.SQRT2;
      views.offer(room, seat, pose);
    }
    views.flush(room, now + ms);
    return new Set(packets.flat().map(([id]) => id));
  };
  assert.deepEqual(wave(0), new Set(seats.slice(1).map(s => s.id)));
  assert.ok(packets.length > 1);
  packets.length = 0;
  const fast = wave(50);
  assert.ok(fast.has(rival.id) && fast.has(seats[1].id));
  assert.ok(!fast.has(seats.at(-2).id));
  views.clear();
  assert.equal(views.due, Infinity);
});
