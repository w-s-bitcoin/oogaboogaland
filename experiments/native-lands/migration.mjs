// Single trusted operator. Only a control process with both private DO bindings
// can coordinate a move. Keep the archive outside either public asset tree.
import { link, mkdir, open, stat, unlink } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { archiveLimit, fingerprint } from "./state.js";

const other = side => side === "core" ? "land" : "core";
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

// Commands are restartable. After retirement the only permitted next write is
// activation of that exact prepared copy. Moving back requires a new backup.
export async function migrate(pair, dir, from, op, hash) {
  requireState(["core", "land"].includes(from), "Choose core or land as the source");
  const to = other(from), source = pair[from], target = pair[to];
  const [a, b] = await Promise.all([source.transfer("status"), target.transfer("status")]);
  requireState(a.side === from && b.side === to && a.name === b.name && a.scope === b.scope,
    "Mismatched services");
  if (op === "status") return { [from]: a, [to]: b };
  const idle = b.phase === "retired" && b.last === a.last || b.phase === "open" && !b.last && !a.last;
  if (op === "drain") {
    requireState(idle && (a.phase === "open" || a.phase === "draining"), "Wrong direction or unfinished move");
    return a.phase === "open" ? source.transfer("drain") : a;
  }
  if (op === "backup") {
    requireState(a.phase === "draining" || a.phase === "frozen", "Drain the source first");
    const frozen = a.phase === "frozen" ? a : await source.transfer("freeze");
    const snapshot = await source.transfer("read", frozen.digest);
    await save(dir, frozen.digest, snapshot);
    return { ...frozen, owners: snapshot.accounts.length };
  }
  if (op === "cancel") {
    if (a.phase === "draining") return source.transfer("cancel");
    requireState(a.phase === "frozen" && a.digest === hash, "Source is not frozen at this backup");
    if (b.phase === "prepared" && b.digest === hash) await target.transfer("discard", hash);
    else requireState(idle, "Target has another operation");
    return source.transfer("cancel", hash);
  }
  requireState(["restore", "verify", "commit"].includes(op), "Unknown transfer command");
  const data = await archive(dir, hash);
  requireState(data.from === from && data.name === a.name && data.scope === a.scope, "Wrong backup");
  const retired = a.phase === "retired" && a.last === hash;
  if (retired && b.phase === "open" && b.last === hash && op === "commit") return b;
  requireState(retired || a.phase === "frozen" && a.digest === hash, "Stale backup");
  if (!retired) {
    const current = await source.transfer("read", hash);
    requireState(await fingerprint(current) === hash, "Source changed");
  }
  if (op === "restore" && idle && !retired) await target.transfer("stage", hash, data);
  else requireState(["prepared", "sealed"].includes(b.phase) && b.digest === hash, "Target is not prepared");
  const copy = await target.transfer("read", hash);
  requireState(await fingerprint(copy) === hash, "Target verification failed");
  if (op !== "commit") return { name: a.name, owners: copy.accounts.length, verified: hash };
  // Once sealed, cancellation cannot discard the only remaining copy if the
  // operator stops between retirement and activation.
  if (b.phase !== "sealed") await target.transfer("seal", hash);
  if (!retired) await source.transfer("retire", hash);
  return target.transfer("activate", hash);
}
