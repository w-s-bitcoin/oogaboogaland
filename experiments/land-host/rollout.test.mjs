// The registry and promotion rules can be checked without a server or an account.
import test from "node:test";
import assert from "node:assert/strict";
import { plan, registry } from "./rollout-plan.mjs";
import { compareSDK, defaultThree, requireSDK, selectCombat } from "../player-sdk/versions.mjs";
import { landOrigin } from "../player-sdk/land-server.mjs";

const coast={id:"coast",repository:"builder/coast",local:"./coast",rooms:true};
const pier={id:"pier",repository:"builder/pier",local:"./pier"};
const custom={id:"custom",repository:"builder/custom",selfHosted:true};
const input={channel:"fixture",mode:"preview",port:8280,lands:[coast,pier,custom]};
const config=registry(input);
const build=(version,extra={})=>row=>{
  assert.ok(!row.selfHosted);
  const {id,local,repository,rooms}=row;
  return {version,local,primaryCombat:1,release:{id,repository,rooms,three:defaultThree,origin:landOrigin(config.sites,id),file:id+"-"+version,...extra}};
};
const first=plan(config,null,"1.0.0",build("1.0.0"));

test("rule: legacy lands stay on 1.x, explicit boundaries are numeric and exclusive",()=>{
  assert.ok(compareSDK("1.10.0","1.9.0")>0);
  requireSDK(undefined,"1.99.0");
  assert.throws(()=>requireSDK(undefined,"2.0.0"),/Needs SDK/);
  const range={min:"1.2.1",before:"1.3.0"};
  requireSDK(range,"1.2.1");
  for (const v of ["1.2.0","1.3.0","2.0.0","1.2","1.2.3-rc","1.02.1"]) assert.throws(()=>requireSDK(range,v));
});

test("contract: compatible lands advance independently, held lands keep their file and owners get a reason",()=>{
  const next=plan(config,first,"1.1.0",row=>build("1.1.0",row===pier ? {sdk:{min:"1.0.0",before:"1.1.0"}} : {})(row));
  assert.deepEqual(next.report.map(r=>r.status),["installed","held","owner-managed"]);
  assert.equal(next.entries[1].current,first.entries[1].current);
  assert.match(next.report[1].reason,/1.1.0/);
  assert.equal(next.report[1].repository,pier.repository);
  const failed=plan(config,next,"1.2.0",()=>{throw Error("Rejected package");});
  assert.deepEqual(failed.entries,next.entries);
  assert.throws(()=>plan(config,next,"1.0.0",build("1.0.0")),/rollback/);
  assert.throws(()=>plan(config,next,"1.2.0",build("1.2.0",{slug:"same"})),/route/);
});

test("rule: rolling back one land restores its bytes and a retry cannot reinstall the rejected version",()=>{
  const next=plan(config,first,"1.0.1",build("1.0.1"));
  const retry=plan(config,next,"1.0.1",build("1.0.1"));
  assert.deepEqual(retry.entries,next.entries);
  const rollback=plan(config,retry,"1.0.1",null,"coast");
  assert.equal(rollback.entries[0].current,first.entries[0].current);
  assert.equal(rollback.entries[1].current,next.entries[1].current);
  const held=plan(config,rollback,"1.0.1",build("1.0.1"));
  assert.equal(held.entries[0].current,first.entries[0].current);
  assert.equal(plan(config,held,"1.0.2",build("1.0.2")).entries[0].current.version,"1.0.2");
  assert.throws(()=>plan(config,rollback,"1.0.1",null,"coast"),/No approved/);
  assert.throws(()=>plan(config,rollback,"1.0.1",null,"custom"),/installed land/);
  for (const three of [undefined,"0.180.0","^"+defaultThree,"~"+defaultThree]) {
    const old=structuredClone(next);
    old.entries[0].prior.release.three=three;
    assert.throws(()=>plan(config,old,"1.0.1",null,"coast"),/No approved/);
    old.entries[0].current.release.three=three;
    const result=plan(config,old,"1.0.2",()=>{throw Error("Unavailable");});
    assert.equal(result.report[0].status,"blocked");
  }
});

test("rule: only a still-approved owner release can be restored on the same SDK",()=>{
  const source=n=>({id:"pier",repository:"builder/pier",reviewId:String(n).repeat(64)});
  const configFor=n=>({...registry({...input,lands:[source(n)]}),following:["pier"]});
  const install=row=>build("1.4.0",{reviewId:row.reviewId})(row);
  const desk={registration:id=>source(id[0])};
  const one=plan(configFor(1),null,"1.4.0",install,null,desk);
  const two=plan(configFor(2),one,"1.4.0",install,null,desk);
  const pinned=plan({...configFor(2),following:[]},one,"1.4.0",install,null,desk);
  assert.equal(pinned.entries[0].prior,null);
  const back=plan(configFor(2),two,"1.4.0",null,"pier",desk);
  assert.equal(back.entries[0].current,one.entries[0].current);
  assert.equal(plan(configFor(2),back,"1.4.0",install,null,desk).report[0].status,"pinned after rollback");
  assert.equal(plan(configFor(3),back,"1.4.0",install,null,desk).report[0].status,"installed");
  desk.registration=()=>{ throw Error("revoked"); };
  assert.throws(()=>plan(configFor(2),two,"1.4.0",null,"pier",desk),/No approved/);
});

test("rule: a land can pin primary physics, accept a camera patch and hold a later swing change",()=>{
  const pinned=registry({...input,lands:[{...coast,primaryCombat:1},pier]});
  const patch=plan(pinned,first,"1.0.1",build("1.0.1"));
  const next=plan(pinned,patch,"1.1.0",row=>({...build("1.1.0")(row),primaryCombat:2}));
  assert.equal(next.entries[0].current.version,"1.0.1");
  assert.match(next.report[0].reason,/primary combat 1/);
  assert.equal(next.entries[1].current.version,"1.1.0");
  const mixed=plan(pinned,patch,"1.1.0",row=>{
    const chosen=selectCombat(row.id==="pier" ? 2 : undefined,row.primaryCombat);
    return {...build("1.1.0",{primaryCombat:chosen})(row),primaryCombat:chosen};
  });
  assert.deepEqual(mixed.report.map(row=>[row.active,row.combat]),[["1.1.0",1],["1.1.0",2]]);
  assert.equal(selectCombat(undefined,2),2);
  assert.equal(selectCombat(),3);
  assert.equal(selectCombat(1),1);
  assert.throws(()=>selectCombat(1,2),/primary combat/);
  assert.throws(()=>selectCombat(99),/Unsupported/);
  const back=plan(pinned,mixed,"1.1.0",null,"pier");
  assert.equal(back.entries[1].current.primaryCombat,1);
  assert.equal(back.entries[0].current,mixed.entries[0].current);
});

test("rule: local packages cannot become account releases or inherit withdrawn grants",()=>{
  const sites={chamber:"https://play.example",lands:"https://lands.example"};
  const worker={chamber:"https://island.example.workers.dev",lands:"https://coast-staging.example.workers.dev",workerLand:"coast"};
  assert.equal(landOrigin(worker,"coast"),worker.lands);
  assert.throws(()=>landOrigin(worker,"pier"),/staging Worker/);
  assert.throws(()=>landOrigin({...worker,lands:worker.chamber},"coast"),/origins/);
  assert.throws(()=>landOrigin({...worker,lands:"https://coast-staging.example.net"},"coast"),/staging Worker/);
  assert.throws(()=>registry({...input,sites,mode:"accounts"}),/Local packages/);
  assert.throws(()=>registry({...input,lands:[coast,coast]}),/duplicate/);
  assert.throws(()=>registry({...input,lands:[{...pier,voice:true}]}),/Invalid/);
  assert.throws(()=>registry({...input,lands:[{...coast,stream:true}]}),/Invalid/);
  assert.throws(()=>registry({...input,lands:[{...custom,rooms:true,shell:true,stream:true}]}),/Invalid/);
  const streaming=registry({...input,lands:[{...coast,shell:true,stream:true}]});
  const live=plan(streaming,null,"1.3.0",build("1.3.0",{shell:true,stream:true}));
  assert.equal(live.entries.length,1);
  const revoked=registry({...input,lands:[{...coast,shell:true}]});
  assert.equal(plan(revoked,live,"1.3.1",()=>{throw Error("broken");}).entries.length,0);
  const held=plan(registry({...input,lands:[{...coast,rooms:false},pier]}),first,"1.1.0",()=>{throw Error("Rejected");});
  assert.deepEqual(held.report.map(r=>r.status),["blocked","held"]);
  assert.equal(held.entries.length,1);
  assert.throws(()=>plan(registry({...input,port:8282}),first,"1.0.1",build("1.0.1")),/origins/);
});
