// One read-only poller for invited builders and the two Core-integrated lands.
// No repository discovery, approval, code execution or deployment here.
import { resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { poll, scan } from "../native-lands/intake.mjs";
import { BuilderDesk } from "./builders.mjs";

const native = ["valhodl", "dsb"];
export function scanReleases(desk, lands = [...desk.activeLands(), ...native], options) {
  return poll(lands, options, async land => {
    if (native.includes(land)) return scan(land, options);
    const { tag, reviewId, state } = await desk.scan(land);
    return { land, tag, reviewId, status: state === "pending" ? "awaiting review" : state };
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [stage, command, land, ...extra] = process.argv.slice(2);
  if (!["scan","watch"].includes(command) || extra.length)
    throw Error("Use land:releases -- <local|staging|production> scan|watch [land]");
  const desk = new BuilderDesk(stage);
  try {
    do {
      const results = await scanReleases(desk, land ? [land] : undefined);
      console.log(JSON.stringify(results, null, 2));
      if (command === "scan") {
        if (results.some(row => row.status === "blocked")) process.exitCode = 1;
        break;
      }
      await wait(5 * 60000);
    } while (true);
  } finally { desk.close(); }
}
