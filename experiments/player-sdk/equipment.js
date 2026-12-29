// Mount just the walking HUD. The game provides geometry, ammo, fuel and pointer semantics.
function bindEquipment(canvas, jump, actionHandler) {
  const $ = id => document.getElementById(id);
  const el = {
    view:$("view-hud"), weapon:$("weapon-hud"), attack:$("attack-hud"), primaryIcon:$("primary-icon"),
    weaponAmmo:$("weapon-ammo-count"), weaponBananas:[...$("weapon-bananas").children],
    magazine:$("magazine-hud"), magazineAmmo:$("magazine-ammo"), magazineFill:$("magazine-fill"),
    magazineLowAmmo:$("magazine-ammo-low"), magazineLowFill:$("magazine-fill-low"),
    jetpack:$("jetpack-hud"), jetpackCompactFuel:$("jetpack-fuel-compact"), jetpackCompactFill:$("jetpack-fuel-compact-fill")
  };
  const { createNode, addChild, boundsOf, createCamera } = BL.scene;
  const iconRendererMod = BL.iconRenderer, gorillaEntry = null, touch = window.matchMedia("(pointer: coarse)");
  const on = (target,type,fn) => target.addEventListener(type,fn,{signal:listeners.signal});
  /* HUD */
  // A different visitor can mount into the previous visitor's DOM.
  jetpackEquipped = undefined;
  weaponOwner = undefined;
  for (const fruit of el.weaponBananas) fruit.removeAttribute("data-filled");
  function click(e) {
    const button = e.currentTarget;
    if (button.hidden || button.disabled) return;
    if (button===el.weapon && (e.detail || weaponButton || !canSwitch)) return;
    if (button===jump) actionHandler("act");
    else if (button===el.attack) {
      if (e.detail || weaponButton) return;
      actionHandler("weapon-attack-down");
      actionHandler("weapon-attack-up");
    } else actionHandler(button.dataset.action);
    canvas.focus({preventScroll:true});
  }
  for (const button of [jump,el.weapon,el.magazine,el.attack,el.view,el.jetpack]) on(button,"click",click);
  let lastMode = "";
  function setMode(cave,combat,view,visible,enabled) {
    const mode = enabled ? combat ? "carry" : "combat" : combat ? "click-and-drag look" : "cursor look";
    el.view.hidden = !visible || !cave;
    if (lastMode===mode) return;
    lastMode = mode;
    el.view.dataset.combat = String(combat);
    el.view.title = "Switch to "+mode;
    el.view.setAttribute("aria-label",el.view.title);
    el.view.setAttribute("aria-pressed",String(combat));
  }
  function setAct(text) {
    if (jump.textContent!==text) jump.textContent = text;
  }
  return {setWeapon,setMagazine,setMode,setJetpack,setAct,finishWeapon};
}
