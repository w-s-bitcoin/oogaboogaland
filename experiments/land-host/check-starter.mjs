// Run after land:pack. Exercise only the archive in an empty npm project and cache.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { Script } from "node:vm";
import { starterAssets } from "../player-sdk/installer-assets.mjs";
import { localSites } from "../player-sdk/land-server.mjs";
import { installLands, readLand } from "../player-sdk/release.mjs";
import { starterVersion } from "./starter.mjs";

test("contract: the offline starter builds the same isolated game as the checkout for each combat pin",async t=>{
  const cwd=mkdtempSync(join(tmpdir(),"obl-builder-"));
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  const archive="create-obl-land-"+starterVersion+".tgz";
  const src=new URL("../../untracked/land-starter/dist/"+archive,import.meta.url);
  const file=join(cwd,archive);
  copyFileSync(src,file);
  const digest=createHash("sha256").update(readFileSync(file)).digest("hex");
  assert.equal(readFileSync(new URL(src.href+".sha256"),"utf8"),digest+"  "+archive+"\n");
  writeFileSync(join(cwd,"package.json"),'{"private":true}');
  execFileSync("npm",["install","--offline","--cache",join(cwd,"cache"),"--ignore-scripts",
    "--no-audit","--no-fund","--no-save","./"+archive],{cwd});
  const root=join(cwd,"node_modules/create-obl-land");
  const load=path=>import(pathToFileURL(join(root,"experiments",path)));
  const {project,start}=await load("land-host/starter.mjs");
  const packed=await load("player-sdk/installer-assets.mjs");
  const installer=await load("player-sdk/release.mjs");
  const dir=join(cwd,"sky-harbor");
  const {connected}=project(dir);
  assert.ok(readFileSync(join(dir,"README.md"),"utf8").includes("./"+archive+" sky-harbor"));
  const land=readLand(connected), source=starterAssets(), offline=packed.starterAssets();
  const sites=localSites(8180);
  const runtime=assets=>(_,combat)=>assets.three+"\n;\n"+assets.adapters.get(combat);
  for (const version of source.adapters.keys()) {
    land.manifest.primaryCombat=version;
    const expected=installLands(cwd,[land],runtime(source),sites);
    const actual=installer.installLands(cwd,[land],runtime(offline),sites);
    assert.deepEqual(actual,expected); // Each filename commits to every byte of the installed HTML.
  }
  await t.test("contract: two local sessions travel once each and authorize the installed room",async t=>{
    await assert.rejects(start(dir,undefined,false,{stream:true}),/Declare multiplayer and gameplayBroadcast/);
    const demo=join(cwd,"two-islands");
    const {url,host,players}=await start(demo,undefined,false,{voiceTest:true,duels:true,stream:true});
    t.after(()=>host.close());
    const {origin,pathname:path}=new URL(url);
    const guest=await fetch(url);
    assert.equal(guest.headers.get("set-cookie"),null);
    assert.ok(!(await guest.text()).includes("data-preview="));
    const chat=await (await fetch(origin+"/guest.js")).text();
    new Script(chat);
    assert.ok(chat.includes("BL.chatGameplay.create") && chat.includes("landBroadcast("));
    const plain=await start(demo,undefined,true);
    t.after(()=>plain.host.close());
    const withoutStream=await (await fetch(new URL("/guest.js",plain.url))).text();
    assert.ok(!withoutStream.includes("BL.chatGameplay.create"),"reopening without --stream disables capture");
    const worklet=await fetch(origin+"/land-voice.js");
    assert.equal(worklet.status,200);
    assert.match(worklet.headers.get("content-type"),/^text\/javascript/);
    const accounts=[];
    for (const link of players) {
      const response=await fetch(link), html=await response.text();
      const {handle,prefix,roomURL,voice,duels,tone,stream}=JSON.parse(atob(html.match(/data-preview="([^"]+)"/)[1]));
      assert.equal(stream.viewer,accounts.length===1);
      assert.equal(stream.host,"ember");
      assert.equal(origin+stream.listener,players[1]);
      assert.match(response.headers.get("permissions-policy"),/microphone=\(\)/);
      assert.equal(tone,accounts.length ? 750 : 500);
      assert.equal(voice,true);
      assert.equal(duels.name,"Beacon Meadow");
      const frame=new URL(html.match(/data-src="([^"]+)"/)[1]);
      const destination={id:"two-islands",origin:frame.origin,file:frame.pathname.slice(1),path};
      const cookie=response.headers.get("set-cookie").split(";")[0];
      const post=(op,data,session=cookie)=>fetch(origin+prefix+op,{method:"POST",
        headers:{origin,cookie:session,"content-type":"application/json"},body:JSON.stringify({...destination,...data})});
      const verifier=crypto.getRandomValues(new Uint8Array(32));
      const text=Buffer.from(verifier).toString("base64url");
      const challenge=createHash("sha256").update(text).digest("base64url");
      const request={challenge,revision:null};
      assert.equal((await post("request",request,"")).status,403);
      const grant=await post("request",request);
      assert.equal(grant.status,200);
      const {code}=await grant.json();
      accounts.push({post,handle,grant:{code,verifier:text},identity:{...request,audience:roomURL}});
    }
    const [first,second]=accounts;
    assert.notEqual(first.handle,second.handle);
    assert.equal((await second.post("exchange",first.grant)).status,403);
    const subjects=new Set();
    for (const {post,handle,grant,identity} of accounts) {
      assert.equal((await post("room-identity",identity)).status,403);
      const who=await (await post("exchange",grant)).json();
      assert.equal(who.mode,"account");
      assert.equal(who.handle,handle);
      subjects.add(who.subject);
      assert.equal((await post("exchange",grant)).status,403);
      const proof=await (await post("room-identity",identity)).json();
      assert.equal(proof.type,"identity");
      const claim=JSON.parse(proof.claim), scope=JSON.parse(claim.scope);
      assert.equal(claim.subject,who.subject);
      assert.ok(scope.includes("voice-v1"));
      assert.deepEqual(scope[8],["Beacon Meadow",[-4,4],[-1,6.5],0]);
    }
    assert.equal(subjects.size,2);
  });
  writeFileSync(join(root,"experiments/player-sdk/prebuilt/three.js"),"truncated");
  assert.throws(()=>packed.starterAssets(),/Damaged starter runtime/);
});
