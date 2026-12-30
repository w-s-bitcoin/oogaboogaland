import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { readLand } from "../player-sdk/release.mjs";
import { listenPair, project } from "./starter.mjs";

function workspace(t) {
  const dir=mkdtempSync(join(tmpdir(),"land-starter-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  return dir;
}

test("regression: another running land cannot block a new preview or take its explicit port",async t=>{
  const first=await listenPair();
  t.after(()=>first.host.close());
  const next=await listenPair();
  t.after(()=>next.host.close());
  assert.notEqual(first.sites.chamber,next.sites.chamber);
  assert.notEqual(first.sites.lands,next.sites.lands);
  await assert.rejects(listenPair(first.host.address().port),/port in use/);
});

test("contract: a starter is a four-file connected package and reopening preserves edits",t=>{
  const dir=join(workspace(t),"misty-cove");
  const {connected,created}=project(dir);
  assert.ok(created);
  assert.deepEqual(readdirSync(connected).sort(),["body.html","game.js","land.json","style.css"]);
  const {manifest,body,script}=readLand(connected);
  assert.equal(manifest.name,"Misty Cove");
  assert.equal(manifest.repository,"your-handle/misty-cove");
  assert.equal(manifest.three,undefined);
  assert.ok(body.includes("Misty Cove") && body.includes("<!-- OOGA -->"));
  assert.ok(script.includes("attachOogaGame("));
  writeFileSync(join(connected,"game.js"),script+"\n// New island");
  assert.equal(project(dir).created,false);
  assert.equal(readLand(connected).script,script+"\n// New island");
});

test("rule: creating a land preserves unrelated folders and rejects invalid IDs before writing",t=>{
  const root=workspace(t);
  for (const id of ["My Land","world-test","bad--name","a".repeat(49)]) {
    const dir=join(root,id);
    assert.throws(()=>project(dir),/lower-case/);
    assert.equal(existsSync(dir),false);
  }
  const dir=join(root,"occupied");
  mkdirSync(dir);
  writeFileSync(join(dir,"README.md"),"Keep me");
  assert.throws(()=>project(dir),/already contains files/);
  assert.equal(readFileSync(join(dir,"README.md"),"utf8"),"Keep me");
  assert.deepEqual(readdirSync(dir),["README.md"]);
});
