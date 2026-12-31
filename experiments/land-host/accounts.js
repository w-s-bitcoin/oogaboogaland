// Trusted host only. No embedded account, character overrides or offline grants.
(() => {
  "use strict";
  const encoded=document.getElementById("land-releases").textContent;
  const catalog=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(encoded),c=>c.charCodeAt(0))));
  installOogaLands(window.BL,catalog,["entropylab"],landStart,askLandVisit,true,"/x/",landIsland);
})();
