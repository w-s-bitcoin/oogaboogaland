// Local gate. The host owns the outfit book and inactive pet sizes. Only the
// visitor's current choices go to the player, independently of land permissions.
function lookPicker($, change) {
  const profile = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob($("looksData").textContent),c=>c.charCodeAt(0))));
  const original = {}, guest = {};
  const clip = sign=>[0,1,0,-1].map(x=>[6*x,7,-6*x,4,4*x,3,2,2,sign*8,1,4,7,5,-4,5,3]);
  const sway = {format:2,idleSeconds:4,idle:clip(1),walk:clip(-1),run:clip(1)};
  let current, sdk;
  function init(engine, mine, demo) {
    sdk = engine;
    current = mine ? original : demo ? guest : {};
    if (!current.look) {
      const {outfits=[],pets=null,movements=null} = mine ? profile : {};
      current.outfits = outfits;
      current.index = -1;
      current.personal = movements;
      current.look = {pets,movements,away:false,equipment:sdk.checkEquipment({}),outfit:null};
      if (demo) {
        const shirt = sdk.items("shirt").find(row=>row.label==="Leopard top");
        if (shirt) outfits.push({name:shirt.label,selection:null,size:100,
          wardrobe:{shirt:{item:shirt.id,version:shirt.version}}});
      }
    }
    return current.look;
  }
  function options(id,rows,value) {
    const select = $(id);
    select.replaceChildren(...rows.map(([k,label])=>new Option(label,k)));
    select.value = value;
  }
  function render(rig) {
    const {look,outfits,index,personal} = current;
    options("outfit",[[-1,"Published look"],...outfits.map((o,i)=>[i,o.name])],index);
    const chosen = look.equipment.selection;
    const hats = [["","Original"],["none","No hat"],...sdk.hats.map(h=>[h.current,h.label])];
    if (chosen?.version && !hats.some(([v])=>v===chosen.version)) hats.push([chosen.version,chosen.item+" (saved)"]);
    options("hat",hats,chosen ? chosen.version || "none" : "");
    $("hatSize").disabled = !chosen?.version;
    $("hatSize").value = rig.hatSize;
    const pet = rig.petChoice, active = pet?.item==="none" ? "none" : pet?.species || "original";
    options("companion",[["original","Original"],...Object.entries(sdk.pets),["none","No pet"]],active);
    $("petSize").disabled = active==="none";
    $("petSize").value = pet?.size || 100;
    const motions = [["","Standard"],["demo","Sway (demo)"]];
    if (personal) motions.splice(1,0,["personal","Personal"]);
    options("motion",motions,!look.movements ? "" : look.movements===sway ? "demo" : "personal");
  }
  function save(patch,sequence) {
    if (!change(patch,sequence)) return false;
    Object.assign(current.look,patch);
    return true;
  }
  // Read the same four public formats the game accepts. A book by itself
  // never equips the first preset or replaces the current visitor.
  function read(text,sequence) {
    const data = JSON.parse(text);
    if (data && Object.hasOwn(data,"outfits")) {
      current.outfits = sdk.parseOutfits(text);
      current.index = -1;
      return "Outfits loaded. Choose one under Appearance.";
    }
    let patch;
    if (data && Object.hasOwn(data,"active")) patch = {pets:data,away:false};
    else if (data && Object.hasOwn(data,"idleSeconds")) patch = {movements:data};
    else if (data && Object.hasOwn(data,"selection")) patch = {equipment:sdk.checkEquipment(data)};
    else return null;
    if (!save(patch,sequence)) throw new Error("Invalid look");
    if (patch.movements) current.personal = data;
    return "Updated your look.";
  }
  function select(id) {
    const look = current.look, value = $(id).value;
    if (id==="outfit") {
      const row = current.outfits[Number(value)];
      const equipment = row ? sdk.checkEquipment({selection:row.selection,size:row.size,wardrobe:row.wardrobe}) : sdk.checkEquipment({});
      if (save({equipment,outfit:equipment.wardrobe})) current.index = Number(value);
    } else if (id==="hat" || id==="hatSize") {
      const equipment = {...look.equipment};
      if (id==="hatSize") equipment.size = Number(value);
      else {
        equipment.selection = value ? {item:value==="none" ? "none" : sdk.hats.find(h=>h.current===value).id,
          version:value==="none" ? null : value} : null;
        equipment.size = 100;
      }
      save({equipment});
    } else if (id==="motion") {
      save({movements:value==="personal" ? current.personal : value==="demo" ? sway : null});
    } else {
      const active = $("companion").value, sizes = {...look.pets?.sizes};
      if (id==="petSize") sizes[active] = Number(value);
      else if (active!=="none") sizes[active] ??= 100;
      save({pets:{format:1,active:active==="none" ? null : active,sizes},away:false});
    }
  }
  return {init,render,read,select};
}
