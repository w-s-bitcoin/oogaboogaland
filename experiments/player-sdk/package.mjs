// Make one data-only GitHub release asset. Only the connected package is
// included. The operator reads it in memory without extracting arbitrary paths.
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { parseLand, validateLand } from "./release.mjs";

import { assetFile, maxDownload, digest, commitId, packSource } from "./owner-package.mjs";
export { assetFile, maxDownload, digest, commitId };
export const packLand=(dir,commit)=>packSource(dir,commit,validateLand);

// Builder-side handoff. The operator fetches the bytes independently from GitHub.
export function submission(dir,tag,commit,out) {
  if (!out || typeof tag!=="string" || !/^[a-z\d][a-z\d._-]{0,99}$/i.test(tag) || !commitId(commit))
    throw Error("Supply --release=<tag>, --commit=<full SHA> and --out=<fresh directory>.");
  const data=packLand(dir,commit);
  const {id:land,repository}=unpackLand(data,commit).manifest;
  if (/^your-handle\//i.test(repository)) throw Error("Set your GitHub repository in land.json first.");
  const request={land,repository,tag,commit,sha256:digest(data)};
  mkdirSync(out);
  writeFileSync(resolve(out,assetFile),data,{flag:"wx"});
  writeFileSync(resolve(out,"submission.json"),JSON.stringify(request,null,2)+"\n",{flag:"wx"});
  return request;
}

export function unpackLand(data,commit) {
  if (data.length>maxDownload || !commitId(commit)) throw new Error("Invalid land release");
  const pkg=JSON.parse(gunzipSync(data,{maxOutputLength:224*1024*1024}).toString("utf8"));
  if (pkg?.format!==1 || pkg.commit!==commit || !pkg.files || typeof pkg.files!=="object" || Array.isArray(pkg.files))
    throw new Error("Release does not match the source commit");
  const names=new Set(Object.keys(pkg.files));
  const land=parseLand((name,max,encoding="utf8")=>{
    const value=pkg.files[name];
    if (!names.delete(name) || typeof value!=="string") throw new Error("Missing land file");
    const bytes=encoding ? Buffer.byteLength(value) : Buffer.from(value,"base64");
    const size=encoding ? bytes : bytes.length;
    if (!size || size>max) throw new Error("Invalid land file size");
    return encoding ? value : bytes;
  },true);
  if (names.size) throw new Error("Undeclared land files");
  return land;
}

if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const [dir,commit,out]=process.argv.slice(2);
  if (!dir || !out) throw new Error("Usage: node package.mjs <connected directory> <full commit SHA> <output directory>");
  const bytes=packLand(dir,commit);
  mkdirSync(out,{recursive:true});
  writeFileSync(resolve(out,assetFile),bytes,{flag:"wx"});
  console.log(assetFile,bytes.length,"bytes",digest(bytes));
}
