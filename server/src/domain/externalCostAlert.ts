import {createHash} from 'node:crypto';
import {compareProjectedExternalCost,type ExpenseProjection} from './externalCostEvidence.ts';
import type {CostThreshold} from './externalCostAnomaly.ts';

export type ExternalCostAlertObservation =
  | {status:'unknown';reason:string}
  | {status:'no_signal';id:string}
  | {status:'candidate';id:string;kind:'increase'|'new_spend';deltaMinor:number;currency:string;
      baselineMinor:number;currentMinor:number;growthBps:number|null};
/** Internal candidate, not an incident, persistent queue item or delivery.
 * Caller must read trusted authorized snapshots and configured policy.
 * No inferred priority, owner or deadline, and no automatic resolution.
 */
export function observeExternalCostAlert(
  baseline:ExpenseProjection,current:ExpenseProjection,policy:CostThreshold,asOfDay:string,
):ExternalCostAlertObservation{
  if(baseline.status!=='complete'||current.status!=='complete')return {status:'unknown',reason:'incomplete_data'};
  const result=compareProjectedExternalCost(baseline,current,policy,asOfDay);
  if(result.status==='unknown')return {status:'unknown',reason:result.reason};
  const b=baseline.window,c=current.window;
  const id='external_cost_'+createHash('sha256').update(JSON.stringify([
    'v1',baseline.accountingKey,b.serviceKey,b.currency,b.startDay,b.endDay,c.startDay,c.endDay,
    policy.minimumIncreaseMinor,policy.increaseBps,
  ])).digest('hex');
  if(result.status==='normal')return {status:'no_signal',id};
  return {status:'candidate',id,kind:result.status,deltaMinor:result.deltaMinor,currency:result.currency,
    baselineMinor:result.baselineMinor,currentMinor:result.currentMinor,growthBps:result.growthBps};
}
