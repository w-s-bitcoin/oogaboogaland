// Optional entry point for a Core installation with separately released native lands.
import core from "../../worker/src/index.js";
import { GameHost as Host } from "../../worker/src/game-host.js";
import { transferable } from "./state.js";
import { withLands } from "./bindings.js";
export class GameHost extends transferable(Host, "core") {}
export { ValhodlRecords, RescueAdmission, LandOperations, LandSnapshots } from "./bindings.js";
export { MigrationStores } from "./move-stores.js";
export * from "../../worker/src/index.js";
export default withLands(core);
