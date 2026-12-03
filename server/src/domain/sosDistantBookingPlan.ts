import {parseDistantOfferTerms,type DistantOfferTerms} from './sosDistantConsent.ts';
import {z} from 'zod';

const instant=z.string().refine(v=>Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v);
const schema=z.object({
  terms:z.unknown(),prepareAt:instant,departureAt:instant,arrivalAt:instant,
  workEndsAt:instant,verifiedAt:instant,validUntil:instant,
}).strict();
export interface DistantBookingSpan {
  startsAt:string;
  endsAt:string;
  departureAt:string;
  arrivalAt:string;
  preparationMinutes:number;
  travelMinutes:number;
  workAndBufferMinutes:number;
}
/** Only verified planning inputs, never a calculated road route. The existing
 * performer_time_reservations span is half-open and limited to 48 hours.
 * Arrival window is NOT the full busy interval. No inferred work duration. */
export function buildDistantBookingSpan(t:DistantOfferTerms,raw:unknown,now:Date):DistantBookingSpan|null{
  const result=schema.safeParse(raw);
  if(!result.success||!Number.isFinite(now.getTime()))return null;
  const x=result.data;
  const terms=parseDistantOfferTerms(x.terms);
  if(!terms.success||JSON.stringify(terms.data)!==JSON.stringify(t))return null;
  const at=now.toISOString();
  if(t.offeredAt>at||t.expiresAt<=at||x.verifiedAt>at||x.validUntil<=at||
      x.verifiedAt>=x.validUntil||x.prepareAt<=at||
      x.prepareAt>x.departureAt||x.departureAt>=x.arrivalAt||x.arrivalAt>=x.workEndsAt||
      x.arrivalAt<t.arrivalFrom||x.arrivalAt>=t.arrivalTo)return null;
  const ms=(s:string)=>Date.parse(s);
  if(ms(x.workEndsAt)-ms(x.prepareAt)>48*3600000)return null;
  return {startsAt:x.prepareAt,endsAt:x.workEndsAt,departureAt:x.departureAt,arrivalAt:x.arrivalAt,
    preparationMinutes:(ms(x.departureAt)-ms(x.prepareAt))/60000,
    travelMinutes:(ms(x.arrivalAt)-ms(x.departureAt))/60000,
    workAndBufferMinutes:(ms(x.workEndsAt)-ms(x.arrivalAt))/60000};
}
