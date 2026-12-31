// Keep deployment decisions and the private monitoring Worker on the same thresholds.
export const interval = 15 * 60000;

export function warnings(row, now, previous) {
  if (!row.release) return ["unreachable"];
  const codes = [];
  if (!row.routed) codes.push("unrouted");
  if (row.hostingBlocked) codes.push("hosting-unavailable");
  if (row.mode !== "open") codes.push(row.mode);
  if (row.revoked.includes(row.release)) codes.push("revoked");
  if (row.usage.until > now) codes.push("overload");
  for (const name of ["errors", "denied", "dropped"])
    if (row[name] > (previous?.[name] || 0)) codes.push(name);
  if (row.players >= row.limits.seats) codes.push("full");
  for (const [key, cap] of Object.entries(row.monthly)) {
    if (row.period[key] >= cap || row.period.exhausted === key) codes.push(key + "-limit");
    else if (row.period[key] >= cap * 0.8) codes.push(key + "-warning");
  }
  if (row.monthly.spentMicros === undefined) {
    if (row.spending !== "global" || row.reviewId) codes.push("spend-unconfigured");
  } else if (!row.period.reportedAt || now - row.period.reportedAt > interval) codes.push("spend-stale");
  return codes;
}
