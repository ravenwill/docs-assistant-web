/** Estimated cost label: "-" when the API has no price for the model (`costUsd: null`). */
export function formatCost(costUsd: number | null): string {
  if (costUsd === null) {
    return '-';
  }
  if (costUsd === 0) {
    return '$0.00';
  }
  return `$${costUsd.toFixed(costUsd < 0.01 ? 4 : 3)}`;
}

export function formatDuration(ms: number): string {
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
}

export function formatCount(value: number): string {
  return new Intl.NumberFormat('en-US').format(value);
}

/** Human wait time for `Retry-After` values, which can be hours for the daily budget. */
export function formatWait(seconds: number): string {
  if (seconds < 90) {
    return `${seconds} second${seconds === 1 ? '' : 's'}`;
  }
  if (seconds < 5400) {
    return `${Math.round(seconds / 60)} minutes`;
  }
  return `${Math.round(seconds / 3600)} hours`;
}
