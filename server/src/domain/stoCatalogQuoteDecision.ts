import {canDecideRepairRevision, repairTotals, type RepairRevision} from './stoRepairRevision.ts';
import {matchesStoCatalogConsent, type StoCatalogQuote} from './stoCatalogQuote.ts';

/** All fields of this snapshot except the request are supplied by the canonical
 * server-side adapter under the same booking/revision lock as the decision write.
 * Never populate it from a browser DTO. Missing binding must not use legacy consent.
 */
export type LockedCatalogQuoteDecision = Readonly<{
  centerId:string; bookingId:string; revision:RepairRevision;
  quote:StoCatalogQuote;
  persistedFingerprint:string;
  authority:Readonly<{
    actorId:string; centerId:string; bookingId:string; version:number;
    canDecide:boolean;
  }>;
}>;
export type CatalogQuoteDecisionRequest = Readonly<{
  centerId:string; bookingId:string; version:number; fingerprint:string;
  decision:'accepted'|'rejected';
}>;
const identifier=(s:unknown):s is string=>typeof s==='string'&&s.length>0&&s.length<=128&&s.trim()===s;
const hex=(s:unknown):s is string=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const amountKeys=['work','parts','workDiscount','partsDiscount'] as const;
const totalKeys=['work','parts','total'] as const;

/** Necessary decision fence, not an authorization provider or persistence layer.
 * No prior consent, equal total, or catalog's latest price is a substitute for
 * the exact stored sent revision. Explicit rejection uses the same binding.
 */
export function canDecideCatalogQuote(
  actorId:string, locked:LockedCatalogQuoteDecision|null, request:CatalogQuoteDecisionRequest,
):boolean {
  try {
    if(!locked||!identifier(actorId)||!identifier(request.centerId)||!identifier(request.bookingId)||
      !Number.isSafeInteger(request.version)||request.version<1||!hex(request.fingerprint)||
      (request.decision!=='accepted'&&request.decision!=='rejected')) return false;
    const {revision,quote,authority,persistedFingerprint}=locked;
    if(locked.centerId!==request.centerId||locked.bookingId!==request.bookingId||
      authority.canDecide!==true||authority.actorId!==actorId||
      authority.centerId!==locked.centerId||authority.bookingId!==locked.bookingId||
      authority.version!==revision.version||
      !canDecideRepairRevision(revision,locked.bookingId,request.version)||
      !hex(persistedFingerprint)||persistedFingerprint!==request.fingerprint||
      quote.kind!=='preliminary'||quote.methodology!=='sto-catalog-quote-v1'||
      !matchesStoCatalogConsent(quote,request)) return false;
    if(!amountKeys.every(key=>quote.amounts[key]===revision.amounts[key])) return false;
    const totals=repairTotals(revision.amounts);
    if(!totalKeys.every(key=>totals[key]===quote.totals[key])) return false;
    return true;
  } catch {
    // Invalid trusted-source payload is not a reason to permit legacy consent.
    return false;
  }
}
