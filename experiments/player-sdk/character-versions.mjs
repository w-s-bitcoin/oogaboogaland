// The registry belongs to the SDK. A land can choose a supported range and
// fallback policy, never its own converter. Revisions stay on the host.
export function createBodyVersions(versions=[{id:"hero-1",upgrade:null}]) {
  const order=id=>{
    if (typeof id!=="string" || !/^hero-[1-9][0-9]{0,8}$/.test(id)) return 0;
    return Number(id.slice(5));
  };
  const bodies=versions.map(({id,upgrade},i)=>{
    if (order(id)!==i+1 || !(upgrade===null || typeof upgrade==="function"))
      throw new Error("Invalid body registry");
    return Object.freeze({id,upgrade});
  });
  const defaults=Object.freeze({oldest:bodies[0].id,newest:bodies.at(-1).id,older:"upgrade",newer:"previous"});
  function declare(spec=defaults) {
    if (!spec || typeof spec!=="object" || Array.isArray(spec) ||
        Object.keys(spec).some(k=>!Object.hasOwn(defaults,k)) ||
        !order(spec.oldest) || order(spec.newest)<order(spec.oldest) || order(spec.newest)>bodies.length ||
        ![undefined,"upgrade","default"].includes(spec.older) ||
        ![undefined,"previous","default"].includes(spec.newer))
      throw new Error("Invalid or unsupported land body range");
    return Object.freeze({...defaults,...spec});
  }
  // The caller verifies ownership and revision bytes. A future version needs
  // only its version ID here. Never decode it with an older reader.
  function resolve(shelf,land={}) {
    const {oldest,newest,older,newer}=declare(land.bodies);
    const fallback=reason=>({kind:"default",version:newest,revision:null,reason});
    if (shelf.withdrawn) return {kind:"withdrawn",version:null,revision:null,reason:"withdrawn"};
    const current=shelf.current;
    if (!current) return fallback("missing");
    const n=order(current.body), lo=order(oldest), hi=order(newest);
    if (!n || n>hi) {
      const reason=n ? "newer" : "invalid";
      if (!n || newer==="previous") for (let i=hi;i>=lo;i--) {
        const version=bodies[i-1].id, revision=shelf.previous?.get(version);
        if (revision?.body===version) return {kind:"previous",version,revision,reason};
      }
      return fallback(reason);
    }
    if (n<lo) {
      if (older!=="upgrade") return fallback("older");
      let revision=current;
      for (let i=n;i<hi;i++) {
        const step=bodies[i-1].upgrade;
        if (!step) return fallback("older");
        revision=step(revision);
        if (revision?.body!==bodies[i].id) return fallback("invalid");
      }
      return {kind:"upgrade",version:newest,revision,reason:"older"};
    }
    return {kind:"current",version:current.body,revision:current,reason:null};
  }
  return Object.freeze({bodies:Object.freeze(bodies),defaults,declare,resolve});
}

export const characterVersions=createBodyVersions();
