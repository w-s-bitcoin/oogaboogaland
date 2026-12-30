// Assemble the real service bindings for the offline isolation rehearsal.
// Only the synthetic caller owns all four named capabilities. No HTTP bridge.
import { randomBytes } from "node:crypto";
import { join, relative } from "node:path";
import { compile } from "../native-lands/artifact.mjs";
import { root, write } from "../native-lands/source.mjs";
import { buildOperator } from "./build.mjs";
import { roomBinding } from "../../worker/src/land-binding.js";

export function operatorLab(tmp, land, venue, game, mod) {
  const dir = join(tmp, "operations"), core = join(tmp, "control");
  const config = buildOperator(land, "local", dir);
  const name = config.name, compatibilityDate = config.compatibility_date;
  const source = compile(join(dir, "wrangler.json"), dir);
  write(core, "service.js", "export { LandOperations, LandSnapshots, LandSessions } from " +
    JSON.stringify(relative(core, join(root, "experiments/native-lands/bindings.js"))) +
    ";\nexport default { fetch() { return new Response(null, { status: 404 }); } };\n");
  write(core, "wrangler.json", { name: "local-control", compatibility_date: compatibilityDate, main: "service.js" });
  const control = compile(join(core, "wrangler.json"), core);
  const entry = (name, entrypoint) => ({ name, entrypoint });
  const caller = [
    'import { DurableObject } from "cloudflare:workers";',
    'export class Caller extends DurableObject {',
    '  async invoke(role, method, input) {',
    '    try {',
    '      const value = role === "Tick" ? await this.env.JOURNAL.getByName("local/" + this.env.LAND).sample() :',
    '        await this.env[role][method](input);',
    '      value?.[Symbol.dispose]?.();',
    '      return JSON.stringify({ value });',
    '    } catch (e) { return JSON.stringify({ error: e.message }); }',
    '  }',
    '}',
    'export default { fetch() { return new Response(null, { status: 404 }); } };'
  ].join("\n");
  const key = randomBytes(32).toString("base64");
  const native = land === "valhodl" || land === "dsb";
  const workers = [{
    name: "local-control", compatibilityDate, modulesRoot: root, modules: [mod("control.js", control)],
    bindings: { LAND_OPS_STAGE: "local", ...(native ? { [land.toUpperCase() + "_CUTOVER"]: venue } :
      { LAND_TRAVEL: "1", LAND_TRAVEL_CATALOG: { releases: [{ id: land, managed: true }] } }) },
    d1Databases: ["DB"],
    durableObjects: { [native ? land.toUpperCase() + "_GAMES" : roomBinding(land)]: game }
  }, {
    name, compatibilityDate, modulesRoot: root, modules: [mod("operator.js", source)],
    bindings: { ...config.vars, BACKUP_KEYS: JSON.stringify({ active: "pilot", keys: { pilot: key } }) },
    durableObjects: { DESK: { className: "Desk", useSQLite: true } },
    queueProducers: { ALERTS: config.queues.producers[0].queue }, r2Buckets: ["ARCHIVES"],
    serviceBindings: Object.fromEntries(config.services.map(row => [row.binding, { ...entry("local-control", row.entrypoint), props: row.props }]))
  }, {
    name: "local-caller", compatibilityDate, modulesRoot: root, modules: [mod("caller.js", caller)],
    bindings: { LAND: land },
    durableObjects: { TEST: { className: "Caller", useSQLite: true },
      JOURNAL: { className: "Desk", scriptName: name, useSQLite: true } },
    serviceBindings: Object.fromEntries(["Observer", "Manager", "Meter", "Recovery"].map(role =>
      [role, entry(name, "Land" + role)]))
  }];
  return { workers, async connect(mf) {
    // Only strings cross Miniflare's Node RPC proxy. No nested live return
    // handles are retained across package streams or a service restart.
    const ns = await mf.getDurableObjectNamespace("TEST", "local-caller");
    const driver = ns.get(ns.idFromName("operator"));
    const call = async (role, method, input = null) => {
      const result = JSON.parse(await driver.invoke(role, method, input));
      if (result.error) throw Error(result.error);
      return result.value;
    };
    return { call, report: () => call("Observer", "report"), sample: () => call("Tick", "sample"),
      bucket: await mf.getR2Bucket("ARCHIVES", name), worker: await mf.getWorker(name) };
  } };
}
