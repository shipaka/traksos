// Earlier-only jitter and bounded admission retry. Neither extends a deadline.
export function earlySpread(periodMs: number, spreadMs: number, sample: number) {
  if (!Number.isSafeInteger(periodMs) || periodMs < 1 ||
      !Number.isSafeInteger(spreadMs) || spreadMs < 0 || spreadMs >= periodMs ||
      !Number.isFinite(sample) || sample < 0 || sample >= 1)
    throw new RangeError('Invalid realtime schedule');
  return periodMs - Math.floor(sample * (spreadMs + 1));
}

// Anchor the next cycle to the previous scheduled due time, not the end of
// the database query. Skip missed intervals rather than issuing catch-up work.
export function nextAuthDue(previousDue: number, now: number, delayMs: number) {
  return Math.max(now, previousDue + delayMs);
}

export function retryDelay(now: number, deadline: number, busyUntil: number, sample: number) {
  const remaining = Math.min(deadline, busyUntil) - now;
  if (remaining <= 0) return null;
  return Math.min(Math.ceil(remaining), 25 + Math.floor(sample * 51));
}
