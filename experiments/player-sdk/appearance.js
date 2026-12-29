// A visit receives only the selected public look. Studio presets stay in the local gate.
// A character file may identify a reviewed builder. Visitor files always remain data.
const wardrobe = BL.characterWardrobe, catalog = BL.equipmentWardrobe;
const hats = BL.equipmentHats, hat = BL.characterEquipment;
function entryFor(data,digest) {
  const row = reader.entry(data,digest), own = builders.get(row.handle);
  if (own && own.handle===row.handle && (own.github || own.handle).toLowerCase()===(row.github || row.handle).toLowerCase()
      && reader.reproducible({source:own.source,baked:data})) {
    return revision(own,data,digest);
  }
  return row;
}
function fields(value,names) {
  return value && typeof value==="object" && !Array.isArray(value) && Object.keys(value).every(key=>names.includes(key));
}
function checkEquipment(value) {
  if (!fields(value,["selection","size","wardrobe"])) throw new Error("Invalid outfit");
  const {selection=null,size=100,wardrobe=null} = value;
  if (selection!==null && (!fields(selection,["item","version"]) || !hats.has(selection.item,selection.version)))
    throw new Error("Unknown hat");
  if (!Number.isInteger(size) || size<80 || size>120) throw new Error("Invalid hat size");
  return {selection:selection && {item:selection.item,version:selection.version},size,wardrobe:catalog.selection(wardrobe)};
}
function appearanceOf(value, prior) {
  if (!fields(value,["movements","pets","equipment","outfit","away"])) throw new Error("Invalid appearance");
  const next = {...prior};
  if (Object.hasOwn(value,"movements")) {
    if (value.movements!==null && !BL.characterMovements.valid(value.movements)) throw new Error("Invalid movements");
    next.movements = value.movements && structuredClone(value.movements);
  }
  if (Object.hasOwn(value,"pets")) next.pet = value.pets===null ? undefined : catalog.repositoryPet(value.pets);
  if (Object.hasOwn(value,"away")) {
    if (typeof value.away!=="boolean") throw new Error("Invalid pet visibility");
    next.away = value.away;
  }
  if (Object.hasOwn(value,"equipment")) next.equipment = checkEquipment(value.equipment);
  if (Object.hasOwn(value,"outfit")) next.outfit = value.outfit===null ? null : catalog.selection(value.outfit);
  return next;
}
// A fresh scene can mount the same active look without a preset library or inactive pets.
function currentAppearance(look) {
  const {movements=null,pet,equipment,outfit=null,away} = look;
  const active = pet?.item==="custom" ? pet.species || "original" : null;
  const pets = pet ? {format:1,active,sizes:active ? {[active]:pet.size} : {}} : null;
  return structuredClone({movements,pets,equipment,outfit,away});
}
function dressVisitor(cave,look) {
  const {selection,size,wardrobe:equipment} = look.equipment;
  // OBL overlays account equipment and the owner's pet choice on the published look.
  // A local Studio preview can also try a named outfit on a reproducible body.
  const worn = wardrobe.compose(cave,equipment,look.pet);
  const combined = look.outfit ? {...wardrobe.split(look.outfit,false), ...wardrobe.split(worn,true)} : worn;
  const fitted = wardrobe.apply(cave,combined);
  const hatted = hat.apply(cave,selection,size);
  return fitted && hatted && (!look.outfit || Object.keys(look.outfit).every(id=>wardrobe.supports(cave,id)));
}
