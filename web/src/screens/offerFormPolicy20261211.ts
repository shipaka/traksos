import {SERVICES} from '../dict.ts';

/** Use the same price caption in the customer review and performer preview. */
export function offerReviewPriceLabel(service:unknown):string|null {
  if(typeof service!=='string'||!Object.hasOwn(SERVICES,service))return null;
  if(service==='consult')return 'Консультация';
  if(service==='tow')return 'Перевозка';
  return 'Выезд';
}

// List readback can confirm offer freshness, not performer eligibility.
// Prices, eligibility and authorization remain server-owned.
export function offerConflictRequiresReadback(status: number, code: string): boolean {
  return status === 409 && ['too_late','auction_closed'].includes(code);
}
export function offerCardActions(myPrice: number | null | undefined, compact: boolean, floor: number, ceil: number) {
  const submitted = myPrice != null;
  return { accept: !submitted, edit: floor !== ceil, withdraw: submitted, skip: !submitted && !compact };
}

/** Only an exact current authorized row can unlock a conflicted form. */
export function offerReadbackMatches(rows: unknown, orderId: string, myPrice: number | null | undefined, limits: {usual:number;floor:number;ceil:number}): boolean {
  if (!Array.isArray(rows)) return false;
  const matches = rows.filter(row => row?.order_id === orderId);
  if (matches.length !== 1) return false;
  const row = matches[0];
  return row.my_price === (myPrice ?? null) && row.limits?.usual === limits.usual && row.limits?.floor === limits.floor && row.limits?.ceil === limits.ceil;
}
