import {offerLimits} from './offers.ts';
import {cappedPct} from './money.ts';

/** Restrictive interim check only: ordinary corridor is retained until an
 * explicit distant-price policy is approved. No new rates or price overrides.
 * The snapshot source must prove that usual and clientFeePct are canonical
 * and current, and that performer price is separately approved. */
export interface DistantPriceEvidence {
  usualCallOutKopecks:number;
  performerCallOutKopecks:number;
  clientFeePct:number;
  offerFloor:number;
  offerCeil:number;
}
export function checkDistantPrice(e:DistantPriceEvidence,expectedTotal:number):boolean {
  const validMoney=(n:number)=>Number.isSafeInteger(n)&&n>=0;
  if(!validMoney(e.usualCallOutKopecks)||!validMoney(e.performerCallOutKopecks)||
      !validMoney(expectedTotal)||!Number.isFinite(e.clientFeePct)||e.clientFeePct<0||e.clientFeePct>100||
      !Number.isFinite(e.offerFloor)||!Number.isFinite(e.offerCeil)||
      e.offerFloor<0||e.offerCeil<e.offerFloor)return false;
  const limits=offerLimits(e.usualCallOutKopecks,e.offerFloor,e.offerCeil);
  if(!validMoney(limits.floor)||!validMoney(limits.ceil)||e.performerCallOutKopecks<limits.floor||
      e.performerCallOutKopecks>limits.ceil)return false;
  const total=e.performerCallOutKopecks+cappedPct(e.performerCallOutKopecks,e.clientFeePct);
  return validMoney(total)&&total===expectedTotal;
}
