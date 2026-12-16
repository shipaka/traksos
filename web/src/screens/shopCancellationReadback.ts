export type CancellationReadback = 'cancelled' | 'finished' | 'unavailable' | 'retry' | 'review' | 'unknown';

function matchingOrder(value: unknown, orderId: string): Record<string, unknown> | null {
  if (!orderId || !value || typeof value !== 'object' || Array.isArray(value)) return null;
  const order = value as Record<string, unknown>;
  return order.id === orderId ? order : null;
}

/** The mutation returns orderView without the read-only cancelAction field. */
export function confirmedShopCancellation(value: unknown, orderId: string): boolean {
  return matchingOrder(value, orderId)?.status === 'cancelled';
}

/** Exact GET must agree with the existing server cancelAction contract.
 * Missing or contradictory capability never permits a new cancellation. */
export function shopCancellationReadback(value: unknown, orderId: string): CancellationReadback {
  const order = matchingOrder(value, orderId);
  if (!order) return 'unknown';
  const { status, cancelAction } = order;
  if (status === 'cancelled' || status === 'done') {
    if (cancelAction !== null) return 'unknown';
    return status === 'cancelled' ? 'cancelled' : 'finished';
  }
  if (status !== 'new' && status !== 'confirmed' && status !== 'ready' && status !== 'shipped') return 'unknown';
  if (cancelAction === null) return 'unavailable';
  if (cancelAction === 'support') return 'review';
  if (status === 'new' && cancelAction === 'cancel') return 'retry';
  return 'unknown';
}
