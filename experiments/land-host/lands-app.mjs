// Operator-side pilot. Only GitHub's installation-token endpoint accepts a
// POST. No builder scripts, shell commands, credentials in URLs or auto-deploy.
import { lstatSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Script } from "node:vm";
import { requireSDK, selectCombat } from "../player-sdk/versions.mjs";
import { signAppJwt } from "../../worker/src/character-app.js";
import { assetFile, commitId, digest, maxDownload, unpackLand } from "../player-sdk/package.mjs";
import { stageReview } from "./review.mjs";

export const stableTag = /^v(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/;
export function newer(tag, previous) {
  const parts = value => {
    if (!stableTag.test(value))
      throw Error("Automatic releases require vMAJOR.MINOR.PATCH");
    return value.slice(1).split(".").map(Number);
  };
  const next = parts(tag);
  if (!previous) return true;
  const last = parts(previous);
  return (next[0] - last[0] || next[1] - last[1] || next[2] - last[2]) > 0;
}

const positive=value=>Number.isSafeInteger(value) && value>0;
function check(condition,message) {
  if (!condition) throw new Error(message);
}
function readOnly(permissions) {
  return permissions?.contents==="read" && Object.entries(permissions).every(([name,value])=>
    (name==="contents" || name==="metadata") && value==="read");
}

async function download(response,size) {
  check(response.status===200 && response.body,"Release asset unavailable");
  const data=Buffer.alloc(size);
  let offset=0;
  for await (const bytes of response.body) {
    offset+=bytes.length;
    check(offset<=size,"Oversized release asset");
    data.set(bytes,offset-bytes.length);
  }
  check(offset===size,"Incomplete release asset");
  return data;
}

export async function inspectLand(options,request=fetch) {
  return inspectRelease(options, request, assetFile, async (data, commit) => {
    const {manifest,script}=unpackLand(data,commit);
    requireSDK(manifest.sdk);
    selectCombat(manifest.primaryCombat);
    new Script(script,{filename:"game.js"});
    return manifest;
  });
}

// Only operator code supplies the format and verifier. Native updates have a distinct
// asset name and must also match the blobs at the tagged commit.
export async function inspectRelease({appId,slug,jwt,repository,ownerId,tag,repositoryId,installationId,latest,known},request,filename,verify) {
  check(positive(ownerId) && positive(appId) && typeof repository==="string" &&
    /^[a-z\d][a-z\d-]{0,38}\/[a-z\d][a-z\d._-]{0,99}$/i.test(repository),"Expected owner/repo and numeric IDs");
  check(!tag || (positive(repositoryId) && /^[a-z\d][a-z\d._-]{0,99}$/i.test(tag)),
    "Supply a plain release tag and the onboarded repository ID");
  const [owner,name]=repository.split("/"), base="/repos/"+repository;
  async function api(path,bearer,body,binary=false) {
    const headers={"user-agent":"obl-lands-pilot","authorization":"Bearer "+bearer,
      accept:binary ? "application/octet-stream" : "application/vnd.github+json"};
    if (body) headers["content-type"]="application/json";
    const response=await request("https://api.github.com"+path,{headers,redirect:"manual",
      method:body ? "POST" : "GET",body:body && JSON.stringify(body),signal:AbortSignal.timeout(binary ? 120000 : 20000)});
    if (binary && response.status===302) {
      // A release asset may redirect to a temporary URL. Never forward the token.
      const url=new URL(response.headers.get("location"));
      check(url.origin==="https://release-assets.githubusercontent.com" && !url.username && !url.password,
        "Unexpected release asset host");
      return request(url,{redirect:"error",signal:AbortSignal.timeout(120000)});
    }
    if (response.status===404 && latest && path===base+"/releases/latest")
      throw Object.assign(Error("No stable release available"),{code:"NO_STABLE_RELEASE"});
    check(response.ok,"GitHub "+path+" returned "+response.status);
    return binary ? response : response.json();
  }

  const app=await api("/app",jwt);
  check(app.id===appId && app.slug===slug && readOnly(app.permissions),"Expected the read-only OBL Lands App");
  const install=await api(base+"/installation",jwt);
  check(positive(install.id) && install.app_id===appId && !install.suspended_at &&
    install.repository_selection==="selected" && readOnly(install.permissions) &&
    install.account?.type==="User" && install.account.id===ownerId && install.account.login===owner,
    "Expected a selected-repository installation by this personal owner");
  if (installationId !== undefined) check(install.id===installationId,"Installation changed since onboarding");
  const access=await api("/app/installations/"+install.id+"/access_tokens",jwt,{
    repositories:[name],permissions:{contents:"read"}
  });
  check(access.token && readOnly(access.permissions),"Expected a read-only installation token");
  const get=(path,binary=false)=>api(path,access.token,null,binary);
  const selected=await get("/installation/repositories");
  const repo=selected.repositories?.[0];
  check(selected.total_count===1 && selected.repositories.length===1 && positive(repo?.id) &&
    repo.owner?.id===ownerId && repo.full_name===repository && repo.private===false &&
    !repo.disabled && !repo.archived,"Expected one active public repository belonging to the builder");
  const builder={appId,installationId:install.id,ownerId,repositoryId:repo.id,repository};
  if (repositoryId !== undefined) check(repositoryId===repo.id,"Repository changed since onboarding");
  if (!tag && !latest) {
    const latest=await get(base+"/releases?per_page=10");
    return {builder,releases:latest.filter(row=>!row.draft && row.published_at).map(row=>row.tag_name)};
  }

  check(repositoryId===repo.id,"Supply the onboarded repository ID");
  const release=await get(base+(latest ? "/releases/latest" : "/releases/tags/"+tag));
  if (latest) {
    check(!tag && release.prerelease===false && typeof release.tag_name==="string" &&
      /^[a-z\d][a-z\d._-]{0,99}$/i.test(release.tag_name),"Expected a stable release tag");
    tag=release.tag_name;
  }
  check(positive(release.id) && !release.draft && release.published_at && release.tag_name===tag,"Expected a published release");
  const assets=release.assets.filter(a=>a.name===filename);
  const asset=assets[0];
  check(assets.length===1 && positive(asset.id) && asset.state==="uploaded" && positive(asset.size) &&
    asset.size<=maxDownload && /^sha256:[a-f0-9]{64}$/.test(asset.digest),"Expected one checksummed "+filename);
  const ref=await get(base+"/git/ref/tags/"+tag);
  let target=ref.object;
  if (target?.type==="tag" && commitId(target.sha)) target=(await get(base+"/git/tags/"+target.sha)).object;
  check(target?.type==="commit" && commitId(target.sha),"Expected a tag resolving to a source commit");
  // An unchanged, previously verified package need not be downloaded on
  // every poll. Explicit submissions and decisions always read the bytes.
  const identity={...builder,tag,commit:target.sha,releaseId:release.id,assetId:asset.id,prerelease:release.prerelease};
  if (known) {
    const existing=known(identity,asset.digest.slice(7));
    if (existing) return {existing};
  }
  const data=await download(await get(base+"/releases/assets/"+asset.id,true),asset.size);
  const sha256=digest(data);
  check("sha256:"+sha256===asset.digest,"GitHub release asset digest mismatch");
  const manifest=await verify(data,target.sha,()=>get(base+"/git/trees/"+target.sha+"?recursive=1"));
  check(manifest.repository===repository,"Package repository does not match the installation");
  return {data,receipt:{...identity,land:manifest.id,sha256}};
}

export async function appCredentials() {
  const appId=Number(process.env.OBL_LANDS_APP_ID), file=process.env.OBL_LANDS_KEY_FILE;
  const slug=process.env.OBL_LANDS_APP_SLUG || "obl-lands";
  check(positive(appId) && file,"Configure OBL_LANDS_APP_ID and OBL_LANDS_KEY_FILE");
  const info=lstatSync(file);
  check(info.isFile() && !(info.mode & 0o077) && info.uid===process.getuid(),"Use an owner-only App key file");
  const jwt=await signAppJwt(appId,readFileSync(file,"utf8"));
  return {appId,slug,jwt};
}

async function main() {
  const [repository,owner,tag,repo]=process.argv.slice(2);
  const {appId,slug,jwt}=await appCredentials();
  const result=await inspectLand({repository,ownerId:Number(owner),appId,slug,jwt,tag,repositoryId:Number(repo)});
  if (!tag) return console.log(JSON.stringify(result,null,2));
  const review=stageReview(result);
  console.log(JSON.stringify({status:"pending review",review,...result.receipt},null,2));
}

if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  main().catch(error=>{
    // Report the operation without printing request objects, key data or signed URLs.
    console.error("Land import failed",error instanceof SyntaxError ? "Invalid JSON" :
      error.message.includes("://") ? "GitHub connection failed" : error.message);
    process.exitCode=1;
  });
}
