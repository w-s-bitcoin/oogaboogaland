// Published metadata fixtures only. The land and test runner need no advisory service.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { monitorThree, requireThreeClear } from "./three-maintenance.mjs";
import { defaultThree, threeSHA512 } from "./versions.mjs";

const next=defaultThree.replace(/\d+$/,n=>Number(n)+1);
const digest=Buffer.alloc(64,1).toString("base64");
const notice="GHSA-2345-6789-cfgh";
function fixture({latest=defaultThree,affected,kind="reviewed",hash=threeSHA512}={}) {
  return async (url,options)=>{
    assert.equal(options.redirect,"error");
    const {hostname,pathname,searchParams}=new URL(url);
    if (hostname==="api.github.com") {
      assert.equal(searchParams.get("ecosystem"),"npm");
      const alert=searchParams.get("affects")==="three@"+affected && searchParams.get("type")===kind;
      return Response.json(alert ? [{ghsa_id:notice}] : []);
    }
    assert.equal(hostname,"registry.npmjs.org");
    const version=pathname==="/three/latest" ? latest : pathname.split("/").pop();
    return Response.json({name:"three",version,dist:{tarball:"https://registry.npmjs.org/three/-/three-"+version+".tgz",
      integrity:"sha512-"+(version===defaultThree ? hash : digest)}});
  };
}

test("rule: hosted staging requires an unchanged pin and both published advisory feeds",async()=>{
  await requireThreeClear(fixture({latest:next}));
  for (const kind of ["reviewed","malware"])
    await assert.rejects(requireThreeClear(fixture({affected:defaultThree,kind})),/GHSA-/);
  await assert.rejects(requireThreeClear(fixture({hash:digest})),/integrity/);
  await assert.rejects(requireThreeClear(async()=>new Response(null,{status:503})),/HTTP 503/);
  await assert.rejects(requireThreeClear((url,options)=>url.includes("type=malware") ?
    Response.json({}) : fixture()(url,options)),/advisory response/);
});

test("contract: automation prepares only an exact, unaffected upgrade and preserves the active alert",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"three-review-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  await monitorThree(fixture(),dir);
  for (const latest of ["^"+next,"~"+next,next+"-rc.1","0.1.0"]) await assert.rejects(monitorThree(fixture({latest}),dir));
  const unsafe=await monitorThree(fixture({latest:next,affected:next}),dir);
  assert.deepEqual(unsafe.candidateAlerts,[notice]);
  assert.deepEqual(readdirSync(dir),[]);
  const request=fixture({latest:next,affected:defaultThree});
  const result=await monitorThree(request,dir);
  assert.deepEqual(result.alerts,[notice]);
  assert.deepEqual(await monitorThree(request,dir),result);
  const diff=readFileSync(result.patch,"utf8");
  assert.ok(diff.includes('+export const defaultThree = "'+next+'";'));
  assert.ok(diff.includes('+export const threeSHA512 = "'+digest+'";'));
  assert.match(diff,/^\+export const sdkVersion = "\d+\.\d+\.\d+";$/m);
});
