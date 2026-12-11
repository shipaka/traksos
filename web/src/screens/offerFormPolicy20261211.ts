// UI policy for performer offer cards. Prices and authorization remain server-owned.
export function offerConflictRequiresReadback(status: number, code: string): boolean {
  return status === 409 && code !== 'session_changed' && code !== 'request_aborted';
}
export function offerCardActions(myPrice: number | null | undefined, compact: boolean, floor: number, ceil: number) {
  const submitted = myPrice != null;
  return { accept: !submitted, edit: floor !== ceil, withdraw: submitted, skip: !submitted && !compact };
}
