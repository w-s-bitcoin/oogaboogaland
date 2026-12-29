// Keep the engine's globals, controls and view preferences local to this SDK instance.
const BL = {}, listeners = new AbortController();
// Own the active bindings explicitly. The pilot removes and reinstalls several
// capture listeners on pause. Use the same capture flag again when it leaves.
const bindings=[];
const captureOf=options=>typeof options==="boolean" ? options : !!options?.capture;
function listen(target,type,fn,options) {
  if (listeners.signal.aborted) return;
  const capture=captureOf(options);
  target.addEventListener(type,fn,options);
  for (const row of bindings)
    if (row.target===target && row.type===type && row.fn===fn && row.capture===capture) return;
  bindings.push({target,type,fn,capture});
}
function unlisten(target,type,fn,options) {
  const capture=captureOf(options);
  target.removeEventListener(type,fn,{capture});
  for (let i=0;i<bindings.length;i++) {
    const row=bindings[i];
    if (row.target===target && row.type===type && row.fn===fn && row.capture===capture) {
      bindings.splice(i,1);
      return;
    }
  }
}
listeners.signal.addEventListener("abort",()=>{
  for (const {target,type,fn,capture} of bindings) target.removeEventListener(type,fn,{capture});
  bindings.length=0;
},{once:true});
const window = {
  BL, requestAnimationFrame:host.requestAnimationFrame?.bind(host),
  clearTimeout:globalThis.clearTimeout.bind(globalThis), setTimeout:globalThis.setTimeout.bind(globalThis),
  get devicePixelRatio() { return host.devicePixelRatio; },
  get innerWidth() { return host.innerWidth; }, get innerHeight() { return host.innerHeight; },
  addEventListener(type, fn, options) {
    // A replacement Ooga can mount with a controller already connected.
    if (type === "gamepadconnected" && host.navigator?.getGamepads) {
      try { for (const pad of host.navigator.getGamepads()) if (pad?.connected) fn({gamepad:pad}); }
      catch { /* Embedded previews may deny gamepad access. */ }
    }
    listen(host,type,fn,options);
  },
  removeEventListener(type,fn,options) { unlisten(host,type,fn,options); },
  matchMedia: host.matchMedia.bind(host)
};
const navigator = host.navigator || globalThis.navigator, KeyboardEvent = host.KeyboardEvent;
const document = host.document, location = { search: "?debug=1" };
// Offline adapter. Publication reads, sign-in and storage are never inherited from the host.
const fetch = () => { throw new Error("No live services in this local adapter"); };
const localStorage = { getItem: () => null, setItem() {} };
// Pet presence can read local rules but has no room notifications.
BL.net = {state:{zone:"local"}, subscribe() {}, sendShot() {}, sendSwing() {}, unsaid:()=>false};
const roster = [];
BL.contributors = {
  roster, activeRoster: roster, traitsFor: name => BL.characters.traitsFor(name),
  ageLabel: () => "", stateFor: () => "working"
};
