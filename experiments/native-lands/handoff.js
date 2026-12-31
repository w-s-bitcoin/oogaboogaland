// Shared by the private Worker and the local filesystem rehearsal.
import { fingerprint } from "./state.js";
const requireState = (ok, why) => { if (!ok) throw Error(why); };

// Commands are restartable. After retirement the only permitted next write is
// activation of that exact prepared copy. Moving back requires a new backup.
export async function handoff(pair, vault, from, op, hash) {
  requireState(["core", "land"].includes(from), "Choose core or land as the source");
  const to = from === "core" ? "land" : "core", source = pair[from], target = pair[to];
  const [a, b] = await Promise.all([source.transfer("status"), target.transfer("status")]);
  requireState(a.side === from && b.side === to && a.name === b.name && a.scope === b.scope,
    "Mismatched services");
  if (op === "status") return { [from]: a, [to]: b };
  const idle = b.phase === "retired" && b.last === a.last || b.phase === "open" && !b.last && !a.last;
  if (op === "measure") {
    const [src, dst] = await Promise.all([source.transfer("measure"), target.transfer("measure")]);
    return { [from]: src, [to]: dst, ready: idle && a.phase === "open" && !a.busy && !b.busy &&
      src.saved && !dst.saved && !dst.owners };
  }
  if (op === "drain") {
    requireState(idle && (a.phase === "open" || a.phase === "draining"), "Wrong direction or unfinished move");
    return a.phase === "open" ? source.transfer("drain") : a;
  }
  if (op === "backup") {
    requireState(a.phase === "draining" || a.phase === "frozen", "Drain the source first");
    const frozen = a.phase === "frozen" ? a : await source.transfer("freeze");
    const snapshot = await source.transfer("read", frozen.digest);
    await vault.save(frozen.digest, snapshot);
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
  requireState(typeof hash === "string" && /^[0-9a-f]{64}$/.test(hash), "Pass the full backup checksum");
  const retired = a.phase === "retired" && a.last === hash;
  if (retired && b.phase === "open" && b.last === hash && op === "commit") return b;
  requireState(retired || a.phase === "frozen" && a.digest === hash, "Stale backup");
  // After sealing, the target itself is a verified durable copy. Finish even
  // if the operator lost its reply and the temporary vault has since expired.
  const data = op === "commit" && b.phase === "sealed" ? await target.transfer("read", hash) : await vault.load(hash);
  requireState(data.from === from && data.name === a.name && data.scope === a.scope &&
    await fingerprint(data) === hash, "Wrong backup");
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
