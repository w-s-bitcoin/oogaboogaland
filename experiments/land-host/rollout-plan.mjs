// An operator registry grants capabilities. A builder package cannot register
// itself, expand those grants, set a destination or select its own review.
import { landOrigin, localSites } from "../player-sdk/land-server.mjs";
import { compareSDK, defaultThree, requireSDK, requireCombat, sdkRange } from "../player-sdk/versions.mjs";

const name=value=>typeof value==="string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) && value.length<=48;
const flags=["rooms","voice","duels","shell","stream","selfHosted"];
const keys=["id","repository","local","reviewId","sdk","primaryCombat",...flags];
// Only the operator can opt a land into following the newest reviewed source.
// The ledger supplies the grants. A registry cannot add to them.
export function approvedRegistry(input,desk) {
  if (input.stage!==desk.stage || (input.mode==="preview")!==(desk.stage==="local"))
    throw Error("Builder environment does not match the registry");
  const lands=input.lands.map(row=>{
    if (row.selfHosted || row.local!==undefined) return row;
    const grant=row.reviewId==="approved" ? desk.latest(row.id) : desk.registration(row.reviewId);
    if (grant.id!==row.id || grant.repository!==row.repository ||
        flags.some(key=>key in row && row[key]!==!!grant[key])) throw Error("Registration differs from approval");
    return {...row,...grant};
  });
  const following=input.lands.filter(row=>row.reviewId==="approved").map(row=>row.id);
  return {...registry({...input,lands}),stage:desk.stage,following};
}
export function registry(input) {
  const {mode,channel,lands,port}=input;
  if (!name(channel) || !["preview","accounts"].includes(mode) || !Array.isArray(lands) ||
      !lands.length || lands.length>64) throw Error("Invalid rollout registry");
  const accounts=mode==="accounts", sites=accounts ? input.sites : localSites(port);
  if (accounts && (!sites?.chamber?.startsWith("https://") || !sites?.lands?.startsWith("https://")))
    throw Error("Account builds require separate HTTPS origins");
  const ids=new Set();
  for (const row of lands) {
    const {id,repository,local,reviewId,selfHosted}=row;
    if (!name(id) || ids.has(id) || typeof repository!=="string" ||
        !/^[a-z0-9][a-z0-9-]*\/[a-z0-9][a-z0-9._-]*$/i.test(repository) ||
        Object.keys(row).some(key=>!keys.includes(key)) ||
        ("primaryCombat" in row && (!Number.isSafeInteger(row.primaryCombat) || row.primaryCombat<1)) ||
        flags.some(key=>key in row && typeof row[key]!=="boolean") ||
        (row.stream && (!row.shell || !row.rooms || selfHosted)) ||
        ((row.duels || row.voice) && !row.rooms)) throw Error("Invalid or duplicate registration: "+id);
    ids.add(id);
    landOrigin(sites,id);
    if (row.sdk!==undefined) sdkRange(row.sdk);
    if (selfHosted) {
      if (local!==undefined || reviewId!==undefined) throw Error("Self-hosted releases are owner-managed");
    } else if (local!==undefined) {
      if (accounts || !local || typeof local!=="string" || reviewId!==undefined)
        throw Error("Local packages require a preview registry");
    } else if (typeof reviewId!=="string" || !/^[a-f0-9]{64}$/.test(reviewId))
      throw Error("Supply a complete review ID for "+id);
  }
  return {accounts,channel,lands,sites,mode};
}

// Keep a release only under the same owner, source approval, site and grants.
// A narrower operator range also applies to fallback and rollback.
function allowed(entry,row,sites,desk) {
  if (!entry || row.selfHosted) return false;
  const r=entry.release;
  if (r.three!==defaultThree || r.id!==row.id || r.repository!==row.repository ||
      entry.local!==row.local || r.origin!==landOrigin(sites,row.id) ||
      (row.primaryCombat!==undefined && row.primaryCombat!==entry.primaryCombat) ||
      flags.some(key=>!!row[key]!==!!r[key])) return false;
  if (r.reviewId!==row.reviewId) {
    if (!desk || !r.reviewId || !row.reviewId) return false;
    let old;
    try { old=desk.registration(r.reviewId); } catch { return false; }
    if (old.id!==row.id || old.repository!==row.repository || flags.some(key=>!!old[key]!==!!row[key])) return false;
  }
  if (row.sdk) {
    try { requireSDK(row.sdk,entry.version); } catch { return false; }
  }
  return true;
}

export function plan(config,previous,version,build,rollback,desk) {
  compareSDK(version,version);
  if (previous && (previous.sites.chamber!==config.sites.chamber || previous.sites.lands!==config.sites.lands))
    throw Error("Use a new channel for different origins");
  if (previous && compareSDK(version,previous.version)<0) throw Error("Use rollback for an older SDK");
  if (rollback && (!previous || version!==previous.version || !config.lands.some(row=>row.id===rollback && !row.selfHosted)))
    throw Error("Rollback requires an installed land and the current host SDK");
  const entries=[], report=[], slugs=new Set();
  for (const row of config.lands) {
    const {id,repository}=row;
    const last=previous?.entries.find(item=>item.current.release.id===id);
    // A fixed review ID never falls back to a different approval.
    const history=config.following?.includes(id) ? desk : null;
    let current=allowed(last?.current,row,config.sites,history) ? last.current : null;
    let prior=allowed(last?.prior,row,config.sites,history) ? last.prior : null;
    const target=row.reviewId ? version+"@"+row.reviewId : version;
    let hold=last?.hold, status, reason;
    if (row.selfHosted) status="owner-managed";
    else if (rollback) {
      if (id===rollback) {
        if (!current || !prior) throw Error("No approved rollback for "+id);
        current=prior;
        prior=null;
        hold=target;
        status="rolled back";
      } else if (last && !current) throw Error("Apply registry changes before rollback");
      else {
        const old=previous.report.find(item=>item.id===id);
        reason=old?.reason;
        status=reason ? old.status : "unchanged";
      }
    } else if (current && hold===target) status="pinned after rollback";
    else {
      try {
        if (row.sdk) requireSDK(row.sdk,version);
        const next=build(row);
        requireCombat(row.primaryCombat,next.primaryCombat);
        requireCombat(next.release.primaryCombat,next.primaryCombat);
        if (!allowed(next,row,config.sites) || next.version!==version)
          throw Error("Package identity or grants differ from registry");
        requireSDK(next.release.sdk,version);
        if (current && JSON.stringify(current)===JSON.stringify(next)) status="unchanged";
        else {
          prior=current;
          current=next;
          status="installed";
        }
        hold=undefined;
      } catch (error) {
        // Filesystem and process failures are global. Don't promote a partial
        // snapshot after e.g. a disk error. Missing local inputs are per land.
        if (error.code && error.code!=="ENOENT") throw error;
        reason=error.message;
        status=current ? "held" : "blocked";
      }
    }
    if (current) {
      const slug=current.release.slug || id;
      if (slugs.has(slug)) throw Error("Conflicting active route: "+slug);
      slugs.add(slug);
      entries.push({current,prior,hold});
    }
    report.push({id,repository,status,active:current?.version,combat:current?.primaryCombat,previous:prior?.version,reason});
  }
  return {sites:config.sites,version,entries,report};
}
