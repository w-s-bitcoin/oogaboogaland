// Contract: installed personal owner -> published tag -> operator review -> isolated build.
import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assetFile, digest, packLand } from "../player-sdk/package.mjs";
import { inspectLand } from "./lands-app.mjs";
import { reviewedLand, stageReview } from "./review.mjs";

test("contract: the builder controls the selected repo and review pins the release",async t=>{
  const root=mkdtempSync(join(tmpdir(),"obl-release-"));
  t.after(()=>rmSync(root,{recursive:true}));
  const repository="builder/shore", commit="a".repeat(40), tag="v1.0.0-pilot.1";
  const manifest={protocol:1,id:"shore",repository,name:"Shore",description:"Visit the shore"};
  const write=(name,contents)=>writeFileSync(join(root,name),contents);
  write("land.json",JSON.stringify(manifest));
  write("body.html","<canvas></canvas>");
  write("game.js","throw new Error('Do not run a land during review');");
  write("style.css","canvas{display:block}");
  write("assets.json",JSON.stringify({"bell.bin":digest("bell")}));
  write("bell.bin","bell");
  const bytes=packLand(root,commit);
  const permissions={contents:"read",metadata:"read"};
  const app={id:9,slug:"obl-lands",permissions};
  const account={id:73,login:"builder",type:"User"};
  const installation={id:25,app_id:app.id,account,repository_selection:"selected",permissions};
  const repo={id:41,full_name:repository,owner:account,private:false};
  const asset={id:6,name:assetFile,state:"uploaded",size:bytes.length,digest:"sha256:"+digest(bytes)};
  const release={id:72,tag_name:tag,published_at:"2026-01-01T00:00:00Z",draft:false,prerelease:true,assets:[asset]};
  const ref={object:{type:"commit",sha:commit}};
  const json=Response.json.bind(Response);
  const fixture=async(url,options)=>{
    const {pathname,origin}=new URL(url);
    if (origin==="https://release-assets.githubusercontent.com") {
      assert.equal(options.headers,undefined);
      return new Response(bytes);
    }
    assert.equal(origin,"https://api.github.com");
    assert.equal(options.redirect,"manual");
    if (options.method==="POST") {
      assert.equal(pathname,"/app/installations/25/access_tokens");
      assert.deepEqual(JSON.parse(options.body),{repositories:["shore"],permissions:{contents:"read"}});
      return json({permissions,token:"test-installation"});
    }
    assert.equal(options.method,"GET");
    if (pathname==="/app") return json(app);
    if (pathname==="/repos/builder/shore/installation") return json(installation);
    assert.equal(options.headers.authorization,"Bearer test-installation");
    if (pathname==="/installation/repositories") return json({total_count:1,repositories:[repo]});
    if (pathname==="/repos/builder/shore/releases") return json([release,{...release,draft:true}]);
    if (pathname==="/repos/builder/shore/releases/tags/"+tag) return json(release);
    if (pathname==="/repos/builder/shore/git/ref/tags/"+tag) return json(ref);
    if (pathname==="/repos/builder/shore/releases/assets/6")
      return Response.redirect("https://release-assets.githubusercontent.com/fixture",302);
    assert.fail("Unexpected path "+pathname);
  };
  const options={appId:app.id,slug:app.slug,jwt:"test-app",repository,ownerId:account.id};
  const inspect=(extra={})=>inspectLand({...options,tag,repositoryId:repo.id,...extra},fixture);
  const status=await inspectLand(options,fixture);
  assert.deepEqual(status.releases,[tag]);
  assert.equal(status.builder.repositoryId,repo.id);
  await assert.rejects(inspect({ownerId:123}),/personal owner/);
  await assert.rejects(inspect({repositoryId:123}),/changed since onboarding/);
  app.permissions={...permissions,contents:"write"};
  await assert.rejects(inspect(),/read-only/);
  app.permissions=permissions;
  installation.repository_selection="all";
  await assert.rejects(inspect(),/selected-repository/);
  installation.repository_selection="selected";
  installation.suspended_at="2026-01-02T00:00:00Z";
  await assert.rejects(inspect(),/selected-repository/);
  delete installation.suspended_at;
  repo.private=true;
  await assert.rejects(inspect(),/public repository/);
  repo.private=false;
  release.draft=true;
  await assert.rejects(inspect(),/published release/);
  release.draft=false;
  ref.object.sha="b".repeat(40);
  await assert.rejects(inspect(),/source commit/);
  ref.object.sha=commit;
  asset.digest="sha256:"+"0".repeat(64);
  await assert.rejects(inspect(),/digest mismatch/);
  asset.digest="sha256:"+digest(bytes);
  const candidate=await inspect(), id=stageReview(candidate,root);
  assert.equal(stageReview(candidate,root),id);
  const land=reviewedLand(id,{root});
  assert.deepEqual(land.manifest,manifest);
  assert.equal(land.assets[0].bytes.toString(),"bell");
  assert.equal(land.review.commit,commit);
  const simulated=stageReview({...candidate,receipt:{...candidate.receipt,simulated:true}},root);
  assert.throws(()=>reviewedLand(simulated,{root,accounts:true}),/local travel/);
  writeFileSync(join(root,id,assetFile),"changed");
  assert.throws(()=>reviewedLand(id,{root}),/changed after staging/);
});
