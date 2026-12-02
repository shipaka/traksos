/**
 * Non-queuing, process-local admission for actual outstanding async auth work.
 * A transport timeout is not completion: callers retain the lease until the
 * underlying operation settles. Release is idempotent.
 */
export function createAuthAdmission(capacity: number) {
  if (!Number.isSafeInteger(capacity) || capacity < 1 || capacity > 1024)
    throw new RangeError('Invalid realtime authorization capacity');
  let active = 0;
  return {
    tryAcquire(): (() => void) | null {
      if (active >= capacity) return null;
      active++;
      let released = false;
      return () => {
        if (released) return;
        released = true;
        active--;
      };
    },
  };
}
