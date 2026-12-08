export type DrainResult = { drained: true; pending: 0 } | { drained: false; pending: number };

/**
 * Tracks the lifetime of actual operations, not just their HTTP sockets.
 * A caller must include all awaited work, including DB operations after a
 * client disconnect. Detached work and WebSocket handlers need explicit
 * registration by their respective owners.
 */
export class ShutdownWork {
  private accepting = true;
  private readonly active = new Set<Promise<unknown>>();

  get isAccepting(): boolean { return this.accepting; }
  get pending(): number { return this.active.size; }

  // null means work was not started; caller must return a truthful unavailable
  // response or leave a durable job for another worker, never report success.
  run<T>(work: () => T | Promise<T>): Promise<T> | null {
    if (!this.accepting) return null;
    // Register before executing even a synchronous or throwing task.
    const task = Promise.resolve().then(work);
    this.active.add(task);
    const remove = () => { this.active.delete(task); };
    void task.then(remove, remove);
    return task;
  }

  stopAdmission(): void {
    this.accepting = false;
  }

  async drain(timeoutMs: number): Promise<DrainResult> {
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 0 || timeoutMs > 2_147_483_647)
      throw new RangeError('Invalid drain timeout');
    this.stopAdmission();
    if (this.pending === 0) return { drained: true, pending: 0 };
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        Promise.allSettled([...this.active]),
        new Promise<void>(resolve => { timer = setTimeout(resolve, timeoutMs); }),
      ]);
      const pending = this.pending;
      return pending === 0 ? { drained: true, pending: 0 } : { drained: false, pending };
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }
}
