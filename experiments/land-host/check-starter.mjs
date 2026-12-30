// Run after land:pack. Exercise only the archive in an empty npm project and cache.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { starterAssets } from "../player-sdk/installer-assets.mjs";
import { localSites } from "../player-sdk/land-server.mjs";
import { installLands, readLand } from "../player-sdk/release.mjs";
import { sdkVersion } from "../player-sdk/versions.mjs";

test("contract: the offline starter builds the same isolated game as the checkout for each combat pin",async t=>{
  const cwd=mkdtempSync(join(tmpdir(),"obl-builder-"));
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  const archive="create-obl-land-"+sdkVersion+".tgz";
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
  const {project}=await load("land-host/starter.mjs");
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
  writeFileSync(join(root,"experiments/player-sdk/prebuilt/three.js"),"truncated");
  assert.throws(()=>packed.starterAssets(),/Damaged starter runtime/);
});
