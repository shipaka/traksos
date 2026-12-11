// Presentation helpers only: never widen the performer API's authorized scope.
export function isPerformerReview(order: {status?: string; unilateral_status?: string}): boolean {
  return ['pending_client','disputed'].includes(order.unilateral_status ?? '') ||
    ['pending_client','disputed'].includes(order.status ?? '');
}
export function normalizePerformerSearch(value: unknown): string {
  return String(value ?? '').toLocaleLowerCase('ru-RU').trim();
}
export function incomingOfferSearchText(offer: Record<string, unknown>, serviceLabel: unknown): string {
  return [offer.number, offer.number == null ? '' : '№'+offer.number, offer.order_id,
    offer.address, offer.brand, offer.description, offer.destination, serviceLabel]
    .map(normalizePerformerSearch).join(' ');
}
export function performerOfferCardId(orderId: string): string {
  return 'work-mobile-offer-'+encodeURIComponent(orderId);
}
export function performerReadEvent(type: string, resource: 'jobs'|'offers'): boolean {
  return type==='connection_restored' || type==='order' || (resource==='offers' && type==='auction');
}
