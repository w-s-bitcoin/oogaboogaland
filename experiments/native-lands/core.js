// Optional entry point for a Core installation with separately released native lands.
import core from "../../worker/src/index.js";
import { withLands } from "./bindings.js";
export { ValhodlRecords, RescueAdmission } from "./bindings.js";
export * from "../../worker/src/index.js";
export default withLands(core);
