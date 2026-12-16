type CheckoutItem = { productId: string; qty: number };
type CheckoutRequest = {
  items: CheckoutItem[];
  delivery: string;
  payment: string;
  orderId: string | null;
  vehicleId: string | null;
  garageTrailerId: string | null;
};

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function itemQuantities(items: unknown): Map<string, number> | null {
  if (!Array.isArray(items) || items.length === 0 || items.length > 50) return null;
  const result = new Map<string, number>();
  for (const item of items) {
    if (!item || typeof item !== 'object' || typeof item.productId !== 'string' ||
        !uuid.test(item.productId) || !Number.isSafeInteger(item.qty) ||
        item.qty < 1 || item.qty > 99 || result.has(item.productId)) return null;
    result.set(item.productId, item.qty);
  }
  return result;
}

/** A successful HTTP response alone is not proof of an order matching this cart.
 * Do not compare prices: the server computes current prices and stock atomically.
 */
export function confirmsShopCheckout(value: unknown, request: CheckoutRequest): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const order = value as Record<string, unknown>;
  if (typeof order.id !== 'string' || !uuid.test(order.id) || order.status !== 'new' ||
      order.delivery !== request.delivery || order.payment !== request.payment ||
      order.orderId !== (request.delivery === 'master' ? request.orderId : null) ||
      order.vehicleId !== request.vehicleId || order.garageTrailerId !== request.garageTrailerId) return false;
  const expected = itemQuantities(request.items);
  const actual = itemQuantities(order.items);
  if (!expected || !actual || expected.size !== actual.size) return false;
  return [...expected].every(([id, qty]) => actual.get(id) === qty);
}
