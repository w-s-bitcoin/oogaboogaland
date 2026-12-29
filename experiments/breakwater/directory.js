// Only the offline demo selects a local bake. A connected host would use
// its own authorized Ooga and active equipment subscriptions directly.
(() => {
  "use strict";
  const BL=window.BL;
  const json=id=>JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(document.getElementById(id).textContent),c=>c.charCodeAt(0))));
  const data=json("local-body"), profile=json("local-profile");
  if (!BL.characters.get(data.character.handle)) throw new Error("Select a bundled visitor for the offline pilot");
  const digest=BL.lifehash.hash(JSON.stringify(data));
  BL.characterLive.hosted(BL.characterBaked.entry(data,digest),data,digest);
  const pet=profile.pets && BL.equipmentWardrobe.repositoryPet(profile.pets);
  const publishedPet=BL.characterLive.pet, publishedMotion=BL.characterLive.movements;
  BL.characterLive.pet=body=>body===data ? pet : publishedPet(body);
  BL.characterLive.movements=body=>body===data ? profile.movements : publishedMotion(body);
  // The lab already has a cave and its own link inside OBL.
  installOogaLands(BL,json("land-releases"),["entropylab"],landStart,
    typeof askLandVisit==="function" ? askLandVisit : null);
})();
