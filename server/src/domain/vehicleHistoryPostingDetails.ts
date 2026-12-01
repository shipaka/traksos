import type {buildVehicleTechnicalHistory} from './vehicleTechnicalHistory.ts';
type History=ReturnType<typeof buildVehicleTechnicalHistory>;
export type PostingSource='ledger_entries'|'service_payment_events';
export type PostingRef={source:PostingSource;operationId:string};
export type CanonicalPosting=PostingRef&{payerId:string;vehicleId:string;postedAtMs:number;
  movement:'payment'|'receipt'|'refund';amountKopecks:string};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const key=(r:PostingRef)=>JSON.stringify([r.source,r.operationId]);
const fail=():never=>{throw new Error('invalid_history_posting_evidence');};
export function collectHistoryPostingRefs(h:History){
  const refs:PostingRef[]=[],seen=new Set<string>();
  for(const w of h.works)for(const r of w.postingRefs){
    if(!['ledger_entries','service_payment_events'].includes(r.source)||!uuid(r.operationId)||seen.has(key(r)))fail();
    seen.add(key(r));refs.push(r);
    if(refs.length>10000)fail();
  }
  return refs;
}
/** Reuse canonical signed money movements. No allocation to material or labor
 * lines, no new total, no amount derived from invoice/work/order status. */
export function projectHistoryPostingDetails(h:History,payerId:string,rows:readonly CanonicalPosting[]){
  const refs=collectHistoryPostingRefs(h),allowed=new Set(refs.map(key));
  if(!uuid(payerId)||!uuid(h.vehicleId)||!Number.isSafeInteger(h.asOfMs)||
    !Array.isArray(rows)||rows.length>refs.length||(h.coverage.postings==='unavailable'&&rows.length))fail();
  const byKey=new Map<string,CanonicalPosting>();
  for(const r of rows){
    if(!r||!allowed.has(key(r))||byKey.has(key(r))||r.payerId!==payerId||r.vehicleId!==h.vehicleId||
      !Number.isSafeInteger(r.postedAtMs)||r.postedAtMs<0||r.postedAtMs>h.asOfMs||
      !(r.movement==='refund'||(r.source==='ledger_entries'?r.movement==='payment':r.movement==='receipt'))||
      typeof r.amountKopecks!=='string'||! /^(0|-?[1-9][0-9]{0,29})$/.test(r.amountKopecks))fail();
    const amount=BigInt(r.amountKopecks);
    if(r.movement==='refund'?amount>=0n:amount<=0n)fail();
    byKey.set(key(r),r);
  }
  const completeness=h.coverage.postings==='unavailable'?'unavailable' as const:
    h.coverage.postings==='complete'&&rows.length===refs.length?'complete' as const:'partial' as const;
  const works=h.works.map(w=>({workKey:w.workKey,operations:w.postingRefs.map(ref=>{
    const row=byKey.get(key(ref));
    return row?{...ref,status:'available' as const,postedAtMs:row.postedAtMs,movement:row.movement,
      amountKopecks:row.amountKopecks,currency:'RUB' as const,
      outsideWorkPeriod:row.postedAtMs<h.fromMs||row.postedAtMs>=h.toMs}:
      {...ref,status:'unavailable' as const};
  })}));
  return {coverage:completeness,works,amountBasis:'posted_client_movements' as const,
    totalsCalculated:false as const,materialAllocationCalculated:false as const,fullPaymentAssessed:false as const};
}
