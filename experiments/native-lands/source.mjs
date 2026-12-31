// The source boundary is owned by OBL. A release cannot add build inputs, change
// script order or supply an entry point, deployment workflow or credential.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { inspectRelease, appCredentials } from "../land-host/lands-app.mjs";
import { digest } from "../player-sdk/package.mjs";
import { asset } from "./package.mjs";

export const root = fileURLToPath(new URL("../../", import.meta.url));
export const output = join(root, "untracked/native-lands");
const plans = {
  valhodl: { group: "keep-scene", game: "keep", kind: "keep", name: "keep:keep:v1",
    shared: ["src/js/keep-progress.js"], server: ["worker/src/games/keep.js"] },
  dsb: { group: "dsb", game: "dsb-rescue", kind: "rescue", name: "dsb-rescue:dsb:v1",
    shared: ["src/js/studio-catalogue.js", "src/js/studio-stage.js", "src/js/rescue-shared.js"],
    server: ["worker/src/games/dsb-rescue.js", "worker/src/rescue-world.js", "worker/src/rescue-routes.js"] }
};
export const read = path => readFileSync(join(root, path), "utf8");
export function write(dir, path, value) {
  const file = join(dir, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, typeof value === "string" ? value : JSON.stringify(value, null, 2) + "\n", { flag: "wx" });
}
export function spec(land) {
  if (!Object.hasOwn(plans, land)) throw Error("Choose valhodl or dsb");
  const plan = plans[land], index = read("src/index.html");
  const paths = [...index.matchAll(/(?:href|src)="([^"]+)" data-defer="([^"]+)"/g)]
    .filter(match => match[2] === plan.group).map(match => "src/" + match[1]);
  if (!paths.some(path => path.endsWith(".css")) || !paths.includes("src/js/scene-" + plan.game.split("-")[0] + ".js") ||
      !plan.shared.every(path => paths.includes(path))) throw Error("Native load order changed");
  return { ...plan, land, paths: paths.concat(plan.server) };
}
export const sourceFiles = (plan, checkout = root) =>
  Object.fromEntries(plan.paths.map(path => [path, readFileSync(join(checkout, path), "utf8")]));
export const sourceId = (plan, files) => digest(JSON.stringify(plan.paths.map(path => [path, digest(files[path])])));
export const pinPath = land => "experiments/native-lands/pins/" + land + ".json";
const ownerIds = ["ownerId", "repositoryId", "appId", "installationId"];
export const sameOwner = (owner, pin) =>
  owner.repository === pin.repository && ownerIds.every(key => owner[key] === pin[key]);
export function confirmedOwner(land, checkout = root) {
  const owner = JSON.parse(readFileSync(join(checkout, "experiments/native-lands/owners.json"), "utf8"))[land];
  if (!owner?.login || owner.repository?.split("/")[0] !== owner.login ||
      !ownerIds.every(key => Number.isSafeInteger(owner[key]) && owner[key] > 0))
    throw Error("Confirm the owner, repository, App and installation IDs first");
  return owner;
}

export function seed(land, dir) {
  const plan = spec(land), files = sourceFiles(plan);
  if (existsSync(dir)) throw Error("Choose a new export directory");
  for (const [path, text] of Object.entries(files)) write(dir, path, text);
  write(dir, "native.json", { land, paths: plan.paths });
  write(dir, "package.mjs", read("experiments/native-lands/package.mjs"));
  write(dir, "test.mjs", read("experiments/native-lands/owner-check.mjs"));
  write(dir, ".github/workflows/native-release.yml", read("experiments/native-lands/owner-release.yml"));
  for (const path of ["LICENSE", "CREDITS.md"]) write(dir, path, read(path));
  write(dir, "README.md", "# " + (land === "dsb" ? "DSB Land" : "Valhodl") + "\n\n" +
    "Unofficial source export from OogaBoogaX/oogaboogaland. Keep the original paths and credits. " +
    "The scene runs inside OBL. Use an OBL development checkout for local testing.\n\n" +
    "Run `node --test test.mjs` locally. Push a stable vMAJOR.MINOR.PATCH tag to package and publish a release using the included workflow. " +
    "For manual packaging, from the clean tagged commit run `node package.mjs <40-character-commit>`. Attach " +
    "`obl-native.json.gz` to that tag's GitHub release. OBL checks the files against the tag, " +
    "reviews the full changes and handles deployment. Coordinate new files or shared protocol changes first.\n");
  return dir;
}

// A Git blob id verifies correspondence to the GitHub tree. The independent
// SHA-256 pin covers the ordered full sources, including client and server.
function blobId(text) {
  return createHash("sha1").update("blob " + Buffer.byteLength(text) + "\0").update(text).digest("hex");
}
export async function candidate(land, options, request = fetch, checkout = root) {
  const plan = spec(land);
  let files;
  if ((!options.tag && !options.latest) || !options.repositoryId) throw Error("Expected an onboarded repository and release tag");
  const { receipt } = await inspectRelease(options, request, asset, async (bytes, commit, treeOf) => {
    const data = JSON.parse(gunzipSync(bytes, { maxOutputLength: 32 * 1024 * 1024 }));
    if (data?.api !== 1 || data.land !== land || data.commit !== commit || !data.files ||
        Object.keys(data.files).length !== plan.paths.length) throw Error("Wrong native release or file set");
    const tree = await treeOf();
    if (tree.truncated || !Array.isArray(tree.tree)) throw Error("Incomplete commit tree");
    const blobs = new Map(tree.tree.map(entry => [entry.path, entry]));
    files = {};
    for (const path of plan.paths) {
      const entry = blobs.get(path), text = data.files[path];
      if (typeof text !== "string" || !text || entry?.type !== "blob" || entry.mode !== "100644" ||
          entry.sha !== blobId(text)) throw Error("Source does not match tagged file " + path);
      files[path] = text;
    }
    return { id: land, repository: options.repository };
  });
  const before = sourceFiles(plan, checkout);
  const changes = plan.paths.filter(path => before[path] !== files[path]);
  const pin = { ...receipt, api: 1, source: sourceId(plan, files) };
  const coordinated = changes.filter(path => plan.shared.includes(path) || path === "worker/src/rescue-routes.js");
  return { files, pin, changes, coordinated, base: sourceId(plan, before) };
}

export function prepare(review, dir, checkout = root) {
  if (existsSync(dir)) throw Error("Use an empty review location");
  const { files, pin, changes, coordinated, base } = review;
  const { land, repository, commit, tag, source } = pin;
  const first = !existsSync(join(checkout, pinPath(land)));
  if (first && changes.some(path => path.startsWith("src/")))
    throw Error("The first " + land + " release must keep OBL's native client unchanged. Submit scene changes separately.");
  if (first && changes.length)
    throw Error("The first " + land + " release must keep OBL's game service unchanged. Submit server changes separately.");
  for (const path of changes) write(dir, "tree/" + path, files[path]);
  write(dir, "tree/" + pinPath(land), pin);
  write(dir, "review.json", { base, changes, coordinated });
  write(dir, "PR.md", [
    "# Update " + land + " to " + tag, "", "## Scope", "",
    "Review [" + repository + "@" + commit.slice(0, 12) + "](https://github.com/" + repository + "/commit/" + commit + ").",
    "Ordered source SHA-256 `" + source + "`.", "",
    ...(first ? ["Initial migration. Compare the existing desktop and phone experience before switching over.", ""] : []),
    coordinated.length ? "Requires a coordinated Core release for " + coordinated.join(", ") + "." : "Review for an independent land deployment.",
    "", ...changes.map(path => "- `" + path + "`"), "", "## Checks", "",
    "GitHub release digest and tagged source blobs verified. Worker tests, compatibility review and staging remain pending.", ""
  ].join("\n"));
  return dir;
}

async function main() {
  const [action, land, arg] = process.argv.slice(2);
  spec(land);
  if (action === "export") return seed(land, arg ? resolve(arg) : join(output, "builders", land));
  if (action !== "prepare" || !arg) throw Error("Use export <land> [directory] or prepare <land> <tag>");
  const owner = confirmedOwner(land);
  const app = await appCredentials();
  if (owner.appId !== app.appId) throw Error("App changed since onboarding");
  const review = await candidate(land, { ...owner, tag: arg, ...app });
  return prepare(review, join(output, "review", land, review.pin.source));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(console.log, error => {
    console.error(error instanceof SyntaxError || error.message.includes("://") ? "Invalid source or GitHub response" : error.message);
    process.exitCode = 1;
  });
}
