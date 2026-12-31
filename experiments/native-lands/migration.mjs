// Single trusted operator. Only a control process with both private DO bindings
// can coordinate a move. Keep the archive outside either public asset tree.
import { link, mkdir, open, stat, unlink } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { archiveLimit, fingerprint } from "./state.js";
import { handoff } from "./handoff.js";

const requireState = (ok, why) => { if (!ok) throw Error(why); };
const file = (dir, hash) => {
  requireState(/^[a-f0-9]{64}$/.test(hash), "Pass the full backup checksum");
  return join(dir, hash + ".json");
};

export async function archive(dir, hash) {
  const handle = await open(file(dir, hash), "r");
  try {
    const info = await handle.stat();
    requireState(info.isFile() && info.size <= archiveLimit && !(info.mode & 0o077), "Invalid or exposed backup file");
    const snapshot = JSON.parse(await handle.readFile("utf8"));
    requireState(await fingerprint(snapshot) === hash, "Backup checksum mismatch");
    return snapshot;
  } finally { await handle.close(); }
}

async function save(dir, hash, data) {
  requireState(await fingerprint(data) === hash, "Source checksum mismatch");
  await mkdir(dir, { recursive: true, mode: 0o700 });
  requireState(!((await stat(dir)).mode & 0o077), "Use a private archive directory");
  const path = file(dir, hash), temp = path + "." + randomUUID();
  const handle = await open(temp, "wx", 0o600);
  try {
    try {
      await handle.writeFile(JSON.stringify(data));
      await handle.sync();
    } finally { await handle.close(); }
    await link(temp, path);
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    // A lost reply can leave a complete archive behind. Never overwrite it.
  } finally { await unlink(temp); }
  const folder = await open(dir, "r");
  try { await folder.sync(); } finally { await folder.close(); }
  await archive(dir, hash);
}

export function migrate(pair, dir, from, op, hash) {
  return handoff(pair, {
    save: (digest, data) => save(dir, digest, data),
    load: digest => archive(dir, digest)
  }, from, op, hash);
}
