// Session-owned, in-memory UI drafts only. Never store private read results.
export class StaffCabinetRefreshDrafts {
  private drafts = new Map<string, unknown>();
  private running = false;
  private listeners = new Set<() => void>();
  private revision = 0;
  get generation(): number { return this.revision; }
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  getBusy = (): boolean => this.running;
  private notify(): void { for (const listener of this.listeners) listener(); }
  read<T>(scope: string, initial: T): T {
    return this.drafts.has(scope) ? this.drafts.get(scope) as T : initial;
  }
  write<T>(scope: string, value: T): void { this.drafts.set(scope, value); }
  forget(scope: string): void { this.drafts.delete(scope); }
  retain(scopes: readonly string[]): void {
    const allowed = new Set(scopes);
    for (const key of this.drafts.keys()) if (!allowed.has(key)) this.drafts.delete(key);
  }
  clear(): void { this.revision++; this.drafts.clear(); }
  // One command gate survives a periodic or forced workspace remount.
  // Never unlock because a view has disappeared: the request may still be running.
  get busy(): boolean { return this.running; }
  begin(): (() => void) | null {
    if (this.running) return null;
    this.running = true;
    this.notify();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.running = false;
      this.notify();
    };
  }
}
