import {cappedPct,commissionPct} from './money.ts';
import {checkDistantPrice,type DistantPriceEvidence} from './sosDistantPrice.ts';
import type {Settings} from './defaults.ts';

export interface DistantCompensation {
  grossCallOutKopecks:number;
  clientFeeKopecks:number;
  customerTotalKopecks:number;
  performerCommissionKopecks:number;
  performerNetCallOutKopecks:number;
}
export interface DistantCompensationInput extends DistantPriceEvidence {
  fees:Settings['fees'];
  priority:boolean;
  orderCreatedAt:Date;
  commissionOverridePct:number|null;
}
const money=(v:number)=>Number.isSafeInteger(v)&&v>=0;
const rate=(v:number)=>Number.isFinite(v)&&v>=0&&v<=100;

/** Call-out only. Work, parts, discounts, points and later adjustments are not
 * included. Never use this projection as a payout or a payment authorization. */
export function calculateDistantCompensation(e:DistantCompensationInput):DistantCompensation|null{
  if(!money(e.performerCallOutKopecks)||!rate(e.clientFeePct)||
      !rate(e.fees.performerCommissionPct)||!rate(e.fees.priorityCommissionPct)||
      (e.commissionOverridePct!==null&&!rate(e.commissionOverridePct))||
      typeof e.priority!=='boolean'||!Number.isFinite(e.orderCreatedAt.getTime()))return null;
  if(e.fees.freeUntil!==null&&(typeof e.fees.freeUntil!=='string'||
      !/^\d{4}-\d{2}-\d{2}$/.test(e.fees.freeUntil)||
      !Number.isFinite(Date.parse(e.fees.freeUntil))))return null;
  const gross=e.performerCallOutKopecks;
  const fee=cappedPct(gross,e.clientFeePct);
  const total=gross+fee;
  if(!checkDistantPrice(e,total))return null;
  const commission=cappedPct(gross,commissionPct(e.fees,{isPriority:e.priority,
    at:e.orderCreatedAt,overridePct:e.commissionOverridePct}));
  const net=gross-commission;
  if(!money(net)||!money(total))return null;
  return {grossCallOutKopecks:gross,clientFeeKopecks:fee,customerTotalKopecks:total,
    performerCommissionKopecks:commission,performerNetCallOutKopecks:net};
}
