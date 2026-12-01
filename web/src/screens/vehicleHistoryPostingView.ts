import type {TechnicalReport} from './vehicleTechnicalHistoryView.ts';
type Ref={source:'ledger_entries'|'service_payment_events';operationId:string};
export type Operation=Ref&({status:'unavailable'}|{status:'available';postedAtMs:number;
  movement:'payment'|'receipt'|'refund';amountKopecks:string;currency:'RUB';outsideWorkPeriod:boolean});
export type PostingDetails={coverage:'complete'|'partial'|'unavailable';works:{workKey:string;operations:Operation[]}[]};
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const money=(v:unknown):v is string=>typeof v==='string'&&/^(0|-?[1-9][0-9]{0,29})$/.test(v);
const stamp=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=8640000000000000;
const key=(r:Ref)=>JSON.stringify([r.source,r.operationId]);
export function decodeHistoryPostingDetails(v:unknown,history:Pick<TechnicalReport,'works'|'coverage'|'asOfMs'>,fromMs:number,toMs:number):PostingDetails|null{
  if(!obj(v)||(v.coverage!=='complete'&&v.coverage!=='partial'&&v.coverage!=='unavailable')||
    v.amountBasis!=='posted_client_movements'||v.totalsCalculated!==false||v.materialAllocationCalculated!==false||
    v.fullPaymentAssessed!==false||!Array.isArray(v.works)||v.works.length!==history.works.length||
    !stamp(fromMs)||!stamp(toMs)||fromMs>=toMs||toMs>history.asOfMs)return null;
  const byWork=new Map(history.works.map(w=>[w.workKey,w])),seen=new Set<string>(),opsSeen=new Set<string>();
  const works:PostingDetails['works']=[];
  let missing=0;
  for(const w of v.works){
    if(!obj(w)||typeof w.workKey!=='string'||seen.has(w.workKey)||!Array.isArray(w.operations))return null;
    const original=byWork.get(w.workKey);
    if(!original||w.operations.length!==original.postingRefs.length)return null;
    seen.add(w.workKey);
    const refs=new Set(original.postingRefs.map(key)),operations:Operation[]=[];
    for(const o of w.operations){
      if(!obj(o)||(o.source!=='ledger_entries'&&o.source!=='service_payment_events')||!uuid(o.operationId))return null;
      const ref:Ref={source:o.source,operationId:o.operationId},k=key(ref);
      if(!refs.has(k)||opsSeen.has(k)||opsSeen.size>=10000)return null;
      opsSeen.add(k);
      if(o.status==='unavailable'){
        if(Object.keys(o).some(k=>!['source','operationId','status'].includes(k)))return null;
        missing++;operations.push({...ref,status:'unavailable'});continue;
      }
      if(o.status!=='available'||!stamp(o.postedAtMs)||o.postedAtMs>history.asOfMs||o.currency!=='RUB'||
        !money(o.amountKopecks)||!['payment','receipt','refund'].includes(String(o.movement))||
        (o.movement!=='refund'&&o.movement!==(o.source==='ledger_entries'?'payment':'receipt'))||
        (o.movement==='refund'?BigInt(o.amountKopecks)>=0n:BigInt(o.amountKopecks)<=0n)||
        o.outsideWorkPeriod!==(o.postedAtMs<fromMs||o.postedAtMs>=toMs))return null;
      operations.push({...ref,status:'available',postedAtMs:o.postedAtMs,movement:o.movement as 'payment'|'receipt'|'refund',
        amountKopecks:o.amountKopecks,currency:'RUB',outsideWorkPeriod:o.outsideWorkPeriod as boolean});
    }
    works.push({workKey:w.workKey,operations});
  }
  const expected=history.coverage.postings==='unavailable'?'unavailable':
    history.coverage.postings==='complete'&&missing===0?'complete':'partial';
  if(v.coverage!==expected||(expected==='unavailable'&&opsSeen.size!==missing))return null;
  return {coverage:v.coverage,works};
}
export type PostingFilter='all'|'payments'|'refunds'|'outside'|'unavailable';
export function visibleHistoryPostings(details:PostingDetails,filter:PostingFilter){
  return details.works.flatMap(w=>w.operations.map(o=>({workKey:w.workKey,operation:o}))).filter(({operation:o})=>
    filter==='all'||(filter==='unavailable'?o.status==='unavailable':o.status==='available'&&
      (filter==='payments'?o.movement!=='refund':filter==='refunds'?o.movement==='refund':o.outsideWorkPeriod)));
}
