// Keep the engine's globals, controls and view preferences local to this SDK instance.
const BL = {}, listeners = new AbortController();
const window = {
  BL, requestAnimationFrame:host.requestAnimationFrame?.bind(host),
  clearTimeout:globalThis.clearTimeout.bind(globalThis), setTimeout:globalThis.setTimeout.bind(globalThis),
  get innerWidth() { return host.innerWidth; }, get innerHeight() { return host.innerHeight; },
  addEventListener(type, fn, options) {
    host.addEventListener(type, fn, {
      ...(typeof options === "boolean" ? { capture: options } : options), signal: listeners.signal
    });
  },
  removeEventListener: host.removeEventListener.bind(host),
  matchMedia: host.matchMedia.bind(host)
};
const document = host.document, location = { search: "?debug=1" };
// Offline adapter. Publication reads, sign-in and storage are never inherited from the host.
const fetch = () => { throw new Error("No live services in this local adapter"); };
const localStorage = { getItem: () => null, setItem() {} };
const roster = [];
BL.contributors = {
  roster, activeRoster: roster, traitsFor: name => BL.characters.traitsFor(name),
  ageLabel: () => "", stateFor: () => "working"
};
