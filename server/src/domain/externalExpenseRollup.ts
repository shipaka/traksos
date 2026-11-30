import { projectExternalCost, type ExpensePeriod, type ExpenseFact, type ExpenseCoverage, type ExpenseProjection } from './externalCostEvidence.ts';

/**
 * P9-17 / P9-20 bridge. The caller supplies the service inventory from an
 * independently authorized canonical accounting scope, never just from the
 * rows that happened to be returned. Totals cover ONLY that explicit inventory,
 * not all business expenses, and are not an income statement.
 */
export interface ExpenseRollupPeriod {
  accountingKey:string;
  currency:string;
  startDay:string;
  endDay:string;
  expectedServiceKeys:readonly string[];
}
export interface ExpenseServiceEvidence {
  serviceKey:string;
  facts:readonly ExpenseFact[];
  coverage:readonly ExpenseCoverage[];
}
type UnknownReason = 'invalid_inventory'|'missing_scope'|'unexpected_scope'|
  'duplicate_scope'|'duplicate_operation'|'source_limit'|'incomplete_service';
type Unknown = {status:'unknown';reason:UnknownReason;serviceKey?:string;totals:null};
type CompleteProjection = Extract<ExpenseProjection,{status:'complete'}>;
const MAX_SERVICES=100, MAX_FACTS=100000;
const validKey=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(v);
function unknown(reason:UnknownReason,serviceKey?:string):Unknown{
  return {status:'unknown',reason,...(serviceKey===undefined?{}:{serviceKey}),totals:null};
}
export function rollupExternalExpenses(period:ExpenseRollupPeriod,
  evidence:readonly ExpenseServiceEvidence[],asOfDay:string){
  const expected=period.expectedServiceKeys;
  if(!validKey(period.accountingKey)||!Array.isArray(expected)||!expected.length||
    expected.length>MAX_SERVICES||!expected.every(validKey)||new Set(expected).size!==expected.length||
    !/^[A-Z]{3}$/.test(period.currency)||!Array.isArray(evidence))return unknown('invalid_inventory');
  if(evidence.length>MAX_SERVICES)return unknown('source_limit');
  const required=new Set(expected);
  const byKey=new Map<string,ExpenseServiceEvidence>();
  const operations=new Set<string>();
  let totalFacts=0;
  for(const entry of evidence){
    if(!entry||!validKey(entry.serviceKey)||!required.has(entry.serviceKey))return unknown('unexpected_scope');
    if(byKey.has(entry.serviceKey))return unknown('duplicate_scope',entry.serviceKey);
    if(!Array.isArray(entry.facts)||!Array.isArray(entry.coverage)||entry.coverage.length>366)
      return unknown('source_limit',entry.serviceKey);
    totalFacts+=entry.facts.length;
    if(totalFacts>MAX_FACTS)return unknown('source_limit');
    for(const fact of entry.facts){
      if(!fact||typeof fact.operationKey!=='string'||!fact.operationKey.length||fact.operationKey.length>128||fact.operationKey.trim()!==fact.operationKey)return unknown('incomplete_service',entry.serviceKey);
      // A repeated canonical operation must not be added under another service.
      // Even if an upstream import erroneously duplicated an estimate and fact,
      // refuse the aggregate instead of choosing one without source evidence.
      if(operations.has(fact.operationKey))return unknown('duplicate_operation',entry.serviceKey);
      operations.add(fact.operationKey);
    }
    byKey.set(entry.serviceKey,entry);
  }
  const projections:CompleteProjection[]=[];
  for(const serviceKey of [...expected].sort()){
    const entry=byKey.get(serviceKey);
    if(!entry)return unknown('missing_scope',serviceKey);
    const p:ExpensePeriod={accountingKey:period.accountingKey,currency:period.currency,
      startDay:period.startDay,endDay:period.endDay,serviceKey};
    const projection=projectExternalCost(p,entry.facts,entry.coverage,asOfDay);
    if(projection.status!=='complete')return unknown('incomplete_service',serviceKey);
    projections.push(projection);
  }
  let charges=0n,credits=0n,fixed=0n,variable=0n,unclassified=0n,estimateCount=0;
  for(const p of projections){
    charges+=BigInt(p.actual.chargesMinor);credits+=BigInt(p.actual.creditsMinor);
    fixed+=BigInt(p.actual.fixedNetMinor);variable+=BigInt(p.actual.variableNetMinor);
    unclassified+=BigInt(p.actual.unclassifiedNetMinor);estimateCount+=p.estimateCount;
  }
  // Aggregate values can exceed safe Number precision even when every input
  // is safe. Emit decimal strings and never round or mix different currencies.
  return {
    status:'complete' as const,
    coverage:'selected_services_only' as const,
    accountingKey:period.accountingKey,currency:period.currency,
    startDay:period.startDay,endDay:period.endDay,timezone:'UTC' as const,
    services:projections.map(p=>({serviceKey:p.window.serviceKey,
      netMinor:String(p.window.amountMinor),estimateCount:p.estimateCount})),
    totals:{chargesMinor:charges.toString(),creditsMinor:credits.toString(),
      netMinor:(charges-credits).toString(),fixedNetMinor:fixed.toString(),
      variableNetMinor:variable.toString(),unclassifiedNetMinor:unclassified.toString()},
    estimateCount,
    // These are actual costs of the selected scopes, never a profit figure
    // or a ready-made forecast input for unclassified or different periods.
    allBusinessExpensesConfirmed:false as const,
  };
}
