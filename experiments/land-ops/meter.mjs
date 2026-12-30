// Trusted billing collector adapter. Never send the provider's underlying
// account report, credentials or any individual player's activity to a land.
import { exposure, zeroUsage } from "../../scripts/phase-budget.mjs";

export function reading(status, counters) {
  const { stage, land, release, revision } = status;
  const { month, measuredAt, usage } = counters;
  if (!stage || !land || stage !== counters.stage || land !== counters.land ||
      !Number.isSafeInteger(measuredAt) || month !== status.period.month ||
      new Date(measuredAt).toISOString().slice(0, 7) !== month)
    throw Error("Mismatched billing interval");
  return { stage, land, release, revision, month, measuredAt, spentMicros: exposure(usage) };
}

// Short rehearsal sensitivity only. One awake game object, measured receive
// rate, no account credit. Exclude Core, storage, media and admission costs.
export function busyMonth({ messages, elapsedMs }, hours = 720) {
  if (!Number.isSafeInteger(messages) || messages < 0 || !Number.isSafeInteger(elapsedMs) || elapsedMs < 1 ||
      !Number.isFinite(hours) || hours <= 0) throw Error("Invalid load sample");
  const objectMs = Math.ceil(hours * 3600000);
  const received = Math.ceil(messages * objectMs / elapsedMs);
  return exposure({ ...zeroUsage(), received, objectMs }) / 1000000;
}
