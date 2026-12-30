// Opt-in loopback rehearsal. Count actual recipient frames independently of
// the coordinator's budget. The generator and clients share one event loop.
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { landVoiceBytes } from "../../worker/src/land-wire.js";

const duration = 12000;
const round = x => Math.round(x * 100) / 100;
const send = (p, data) => p.ws.send(JSON.stringify(data));
const packet = (event, p, type, check) => event(p.ws, "message", e =>
  typeof e.data === "string" && e.data.startsWith('{"type":"' + type + '"') && check(JSON.parse(e.data)), type)
  .then(e => JSON.parse(e.data));

async function gather(h, n, enter, event) {
  const players = [];
  // Pace roster changes (join and voice opt-in each publish a full roster).
  // Measure continuous play separately from the cost of admission.
  for (let i = 0; i < n; i += 4) {
    const group = await Promise.all([0,1,2,3].map(j => enter(h, 101+i+j)));
    players.push(...group);
    for (const p of group) {
      p.ws.binaryType = "arraybuffer";
      send(p, { poses: 1 });
      send(p, { voice: "listen", radius: 6, peers: [] });
    }
    await sleep(Math.max(60, 550 * (players.length / 128) ** 2 * 128 / n));
  }
  players.sort((a,b) => a.slot - b.slot);
  const a = players[0], b = players[n-1];
  const report = await h.status();
  assert.equal(report.players, n);
  assert.equal(report.voice, n);
  assert.equal(report.dropped, 0);
  assert.equal(report.scaling.homes, report.scaling.maximum);
  assert.equal(report.scaling.owners, report.scaling.maximum);
  assert.equal((await h.joinPlayer(1000)).status, 429);
  const heard = packet(event, a, "roster", m => m.flags === 4);
  for (const p of players) {
    const talk = p === a || p === b;
    send(p, { voice: talk ? "talk" : "listen", radius: 6,
      peers: (talk ? players.filter(q => q !== p) : [a,b]).map(q => q.seat) });
    p.pose = Array(31).fill(0);
    p.pose[5] = 1;
  }
  send(b, { action: "activate", key: 2 });
  const roster = await heard;
  assert.deepEqual(new Set(roster.players.filter(p => p.listening).map(p => p.id)), new Set(players.map(p => p.seat)));
  return players;
}

function position(p, close, tick) {
  const data = p.pose;
  data[0] = close ? (p.slot % 16 - 8) * .125 : p.slot * 20;
  data[2] = Math.floor(p.slot / 16) * .2 + tick * .001;
  data[3] = tick / 100;
  send(p, data);
}

async function challenge(a, b, event) {
  const invited = packet(event, b, "duel", m => m.phase === "invited");
  send(a, { duel: "challenge", id: b.seat });
  const offer = await invited;
  assert.equal(offer.peer, a.seat);
  const active = packet(event, a, "duel", m => m.phase === "active" && m.id === offer.id);
  send(b, { duel: "accept", id: offer.id });
  return active;
}

function percentile(hist, fraction) {
  let left = Math.ceil(hist.reduce((a,b) => a+b, 0) * fraction);
  if (!left) return null;
  return hist.findIndex(n => (left -= n) <= 0);
}

async function measure(t, h, players, close, event) {
  const n = players.length, a = players[0], b = players[n-1];
  const known = new Set(players.map(p => p.seat));
  const poses = new Float64Array(duration / 50 + 1), times = new Uint32Array(10001);
  const intervals = new Uint32Array(duration + 1);
  const samples = [a, players[n/2], b];
  const controller = new AbortController();
  let delivered = 0, audio = 0, invalid = 0, batches = 0, closest = 0, opponents = 0, hit = false;
  // Establish fresh positions at both ends before starting audio.
  const ready = [a,b].map(p => packet(event, p, "poses", m =>
    m.rows.some(([id,data]) => id === (p === a ? b : a).seat && data[3] === 0)));
  for (const p of players) position(p, close, 0);
  await Promise.all(ready);
  await sleep(200);
  const duel = close && await challenge(a, b, event);
  for (const p of players) {
    const sample = samples.includes(p);
    const neighbor = players[p.slot ^ 1].seat;
    if (sample) p.seen = new Map();
    p.ws.addEventListener("message", e => {
      const value = e.data;
      if (typeof value !== "string") {
        const slot = new Uint8Array(value)[0];
        if (value.byteLength !== landVoiceBytes || slot === p.slot || (slot !== 0 && slot !== n-1)) invalid++;
        audio++;
      } else if (value.startsWith('{"type":"poses"')) {
        const { rows } = JSON.parse(value);
        if (!rows.length || rows.length >= n || value.length > 16384) invalid++;
        delivered += rows.length;
        batches++;
        if (!sample) return;
        const now = performance.now();
        for (const [id,data] of rows) {
          const start = poses[Math.round(data[3]*100)];
          if (!start || p.seat === id || !known.has(id)) { invalid++; continue; }
          if (id === neighbor) closest++;
          if ((p === a && id === b.seat) || (p === b && id === a.seat)) opponents++;
          const previous = p.seen.get(id);
          if (previous) intervals[Math.min(duration, Math.floor(now - previous))]++;
          p.seen.set(id, now);
          times[Math.min(times.length-1, Math.floor(now - start))]++;
        }
      } else if (value.startsWith('{"type":"pose"')) {
        invalid++;
      } else if (p === b && duel && value.startsWith('{"type":"duel"')) {
        const m = JSON.parse(value);
        if (m.id === duel.id && m.hp < duel.hp) hit = true;
      }
    }, { signal: controller.signal });
  }
  // Start on a fresh accounting second. Skip missed deadlines instead of
  // making a slow generator burst past the room's packet rate.
  await sleep(1010 - Date.now() % 1000);
  const before = await h.status();
  const voice = new Uint8Array(landVoiceBytes);
  const start = performance.now();
  let move = 0, talk = 0, ticks = 0, frames = 0, swing = false;
  while (true) {
    const elapsed = performance.now() - start;
    if (elapsed >= duration) break;
    if (elapsed >= move) {
      poses[++ticks] = performance.now();
      for (const p of players) position(p, close, ticks);
      move = (Math.floor(elapsed/50)+1)*50;
    }
    if (elapsed >= talk) {
      a.ws.send(voice);
      b.ws.send(voice);
      frames += 2;
      talk = (Math.floor(elapsed/40)+1)*40;
    }
    if (duel && !swing && elapsed >= 3200) {
      send(a, { duel: "attack", id: duel.id, input: "swing" });
      swing = true;
    }
    await sleep(Math.max(1, start + Math.min(move,talk) - performance.now()));
  }
  await sleep(1000);
  controller.abort();
  const after = await h.status();
  const submitted = after.submitted-before.submitted, replaced = after.replaced-before.replaced;
  const confirmed = after.confirmed-before.confirmed;
  t.diagnostic("CROWD " + JSON.stringify({
    n, layout: close ? "pier" : "spread", homes: after.scaling.homes, owners: after.scaling.owners,
    players: after.players, seconds: duration/1000, hz: round(ticks*1000/duration), delivered, sent: ticks*n,
    submitted, replaced, confirmed, gap95: percentile(intervals,.95),
    batches, neighborHz: round(closest*1000/(duration*samples.length)),
    oppositeHz: round(opponents*1000/(duration*2)),
    receivedHz: round(delivered*1000/(duration*n*(n-1))),
    deliveryPct: round(100*delivered/(ticks*n*(n-1))), minPeers: Math.min(...samples.map(p => p.seen.size)),
    p50: percentile(times,.5), p95: percentile(times,.95), p99: percentile(times,.99),
    frames, audio, audioPct: close ? round(100*audio/(frames*(n-1))) : null,
    wireMiBs: round((after.period.wireBytes-before.period.wireBytes)*1000/duration/1048576),
    drops: after.dropped-before.dropped, errors: after.errors-before.errors, reason: after.reason, invalid,
    hit: close ? hit : null
  }));
  assert.equal(after.players, n);
  assert.equal(after.voice, n);
  assert.equal(after.errors, 0);
  assert.equal(invalid, 0);
  for (const p of samples) assert.equal(p.seen.size, n-1);
  assert.ok(batches > 0 && batches < delivered);
  assert.ok(delivered > 0 && delivered <= ticks*n*(n-1));
  if (!close) assert.equal(audio, 0);
  else {
    assert.ok(audio > 0 && audio <= frames*(n-1));
    const ended = packet(event, b, "duel", m => m.phase === "ended" && m.id === duel.id);
    send(a, { duel: "yield", id: duel.id });
    assert.equal((await ended).winner, b.seat);
    assert.ok(hit, "The opponent received damage during the crowd test");
  }
}

export async function exerciseCrowd(t, h, n, enter, event) {
  const players = await gather(h, n, enter, event);
  await sleep(1100);
  await measure(t, h, players, false, event);
  await measure(t, h, players, true, event);
  return players;
}
