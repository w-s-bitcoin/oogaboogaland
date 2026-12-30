// One offline install path for the package contracts and the backend release gate.
// The caller owns the empty directory and removes it after the rehearsal.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { starterVersion } from "./starter.mjs";

export async function installStarter(cwd) {
  const archive="create-obl-land-"+starterVersion+".tgz";
  const src=new URL("../../untracked/land-starter/dist/"+archive,import.meta.url);
  const file=join(cwd,archive);
  copyFileSync(src,file);
  const digest=createHash("sha256").update(readFileSync(file)).digest("hex");
  assert.equal(readFileSync(new URL(src.href+".sha256"),"utf8"),digest+"  "+archive+"\n");
  writeFileSync(join(cwd,"package.json"),'{"private":true}');
  execFileSync("npm",["install","--offline","--cache",join(cwd,"cache"),"--ignore-scripts",
    "--no-audit","--no-fund","--no-update-notifier","--no-save","./"+archive],{cwd});
  const root=join(cwd,"node_modules/create-obl-land");
  const load=path=>import(pathToFileURL(join(root,"experiments",path)));
  const {project,start}=await load("land-host/starter.mjs");
  const packed=await load("player-sdk/installer-assets.mjs");
  const installer=await load("player-sdk/release.mjs");
  return {project,start,packed,installer,archive,digest,root};
}
