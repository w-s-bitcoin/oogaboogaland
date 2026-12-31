// A review lives outside both web roots. The ID covers the GitHub identity,
// release, tag target, and exact package digest. Import alone publishes nothing.
import { lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assetFile, digest, maxDownload, unpackLand } from "../player-sdk/package.mjs";

export const reviews=fileURLToPath(new URL("../../untracked/land-reviews/",import.meta.url));
const idPattern=/^[a-f0-9]{64}$/;
export const reviewKey=receipt=>digest(JSON.stringify(receipt,null,2)+"\n");
export function stageReview({receipt,data},root=reviews) {
  const text=JSON.stringify(receipt,null,2)+"\n", id=reviewKey(receipt), dir=resolve(root,id);
  if (receipt.sha256!==digest(data)) throw new Error("Review package mismatch");
  mkdirSync(dir,{recursive:true});
  for (const [file,content] of [[assetFile,data],["review.json",text]]) {
    const path=resolve(dir,file);
    try { writeFileSync(path,content,{flag:"wx"}); }
    catch (error) {
      if (error.code!=="EEXIST" || digest(readFileSync(path))!==digest(content)) throw error;
    }
  }
  return id;
}

export function reviewedLand(id,{root=reviews,accounts=false}={}) {
  if (!idPattern.test(id)) throw new Error("Use the complete review ID");
  const dir=resolve(root,id);
  function read(name,max,expected) {
    const path=resolve(dir,name), info=lstatSync(path);
    if (!info.isFile() || info.size>max) throw new Error("Invalid review file");
    const bytes=readFileSync(path);
    if (digest(bytes)!==expected) throw new Error("Review changed after staging");
    return bytes;
  }
  const review=JSON.parse(read("review.json",4096,id));
  if (accounts && review.simulated) throw new Error("Simulated releases require local travel");
  const land=unpackLand(read(assetFile,maxDownload,review.sha256),review.commit);
  if (land.manifest.id!==review.land || land.manifest.repository!==review.repository)
    throw new Error("Review identity changed");
  return {...land,review:{id,commit:review.commit}};
}
