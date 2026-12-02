import type {Queryable} from '../db/index.ts';
import {conflict,type AuthUser} from '../http/router.ts';
import type {InternalRepairScope,MaterialLine} from '../domain/fleetInternalRepair.ts';
import type {StockEvent} from '../domain/fleetOwnStock.ts';
import {readConfirmedRepairMaterials,type HistoricalMaterialGrant} from './fleetConfirmedRepairMaterialRead.ts';

const fail=():never=>{throw conflict('material_stock_trace_inconsistent');};
const limit=200;
type Receipt={eventId:string;sequence:number;receiptRef:string;atMs:number;quantity:number};
type SupplierReturn={eventId:string;sequence:number;stockReceiptEventId:string;returnRef:string;atMs:number;quantity:number;
  timing:'before_issue'|'before_or_at_confirmation'|'after_confirmation'};
type Trace={lineId:string;skuId:string;issueId:string;reservationId:string;demandRef:string;
  issueEventId:string;issueSequence:number;issuedAtMs:number;issuedQuantity:number;returnedQuantity:number;
  consumedQuantity:number;returns:{eventId:string;sequence:number;atMs:number;quantity:number;condition:'serviceable'|'quarantine'}[];
  receiptHistory:{observedCount:number;truncated:boolean;receipts:Receipt[];inventoryCountObserved:boolean;
    writeoffObserved:boolean;otherIssueObserved:boolean;serviceableReturnObserved:boolean;
    supplierReturnHistory:{observedCount:number;truncated:boolean;returns:SupplierReturn[];refundVerified:false}};
  receiptAllocation:'unproven';valuation:'not_calculated'};

function trace(skuId:string,events:readonly StockEvent[],m:MaterialLine,confirmedAtMs:number):Trace{
  const idx=events.findIndex(e=>e.kind==='issued'&&e.issueId===m.issueId),issue=events[idx];
  if(idx<0||!issue||issue.kind!=='issued'||issue.atMs>confirmedAtMs||m.skuId!==skuId)return fail();
  const prior=events.slice(0,idx);
  const reservation=prior.find(e=>e.kind==='reserved'&&e.reservationId===issue.reservationId);
  if(!reservation||reservation.kind!=='reserved')return fail();
  const receipts:Receipt[]=[],priorReceiptIds=new Set<string>();
  let observedCount=0,inventoryCountObserved=false,writeoffObserved=false,otherIssueObserved=false,serviceableReturnObserved=false;
  for(let i=0;i<prior.length;i++){
    const e=prior[i];
    if(e.kind==='received'){
      priorReceiptIds.add(e.id);
      observedCount++;if(receipts.length<limit)receipts.push({eventId:e.id,sequence:i+1,receiptRef:e.receiptRef,atMs:e.atMs,quantity:e.quantity});
    }else if(e.kind==='counted')inventoryCountObserved=true;
    else if(e.kind==='written_off')writeoffObserved=true;
    else if(e.kind==='issued')otherIssueObserved=true;
    else if(e.kind==='returned'&&e.condition==='serviceable')serviceableReturnObserved=true;
  }
  // A supplier return is a separate stock movement, not a return from
  // this repair. Include later observations against pre-issue receipts
  // without changing the already verified repair consumption.
  const supplierReturns:SupplierReturn[]=[];let supplierReturnCount=0;
  for(let i=0;i<events.length;i++){
    const e=events[i];
    if(e.kind!=='supplier_returned'||!priorReceiptIds.has(e.stockReceiptEventId))continue;
    supplierReturnCount++;
    if(supplierReturns.length<limit)supplierReturns.push({eventId:e.id,sequence:i+1,
      stockReceiptEventId:e.stockReceiptEventId,returnRef:e.returnRef,atMs:e.atMs,quantity:e.quantity,
      timing:i<idx?'before_issue':e.atMs<=confirmedAtMs?'before_or_at_confirmation':'after_confirmation'});
  }
  const returns:Trace['returns']=[];let returnedQuantity=0;
  for(let i=idx+1;i<events.length;i++){
    const e=events[i];
    if(e.kind!=='returned'||e.issueId!==m.issueId)continue;
    if(e.atMs>confirmedAtMs||returns.length>=limit)return fail();
    returnedQuantity+=e.quantity;returns.push({eventId:e.id,sequence:i+1,atMs:e.atMs,quantity:e.quantity,condition:e.condition});
  }
  if(issue.quantity-returnedQuantity!==m.quantity)return fail();
  return {lineId:m.lineId,skuId,issueId:m.issueId,reservationId:reservation.reservationId,demandRef:reservation.demandRef,
    issueEventId:issue.id,issueSequence:idx+1,issuedAtMs:issue.atMs,issuedQuantity:issue.quantity,returnedQuantity,
    consumedQuantity:m.quantity,returns,receiptHistory:{observedCount,truncated:observedCount>receipts.length,receipts,
      inventoryCountObserved,writeoffObserved,otherIssueObserved,serviceableReturnObserved,
      supplierReturnHistory:{observedCount:supplierReturnCount,truncated:supplierReturnCount>supplierReturns.length,
        returns:supplierReturns,refundVerified:false}},
    receiptAllocation:'unproven',valuation:'not_calculated'};
}
// Caller owns one primary PG read-only repeatable-read transaction, shared
// query/row budget, fresh historical stock AND procurement permissions.
// Internal reconciliation evidence only. No raw reason/worker/contact fields.
export async function readConfirmedRepairMaterialStockTrace(q:Queryable,actor:AuthUser,scope:InternalRepairScope,
  asOfMs:number,authorize:HistoricalMaterialGrant){
  const traces:Trace[]=[];
  let emitted=0;
  const physical=await readConfirmedRepairMaterials(q,actor,scope,asOfMs,authorize,(sku,events,materials,confirmedAtMs)=>{
    for(const m of materials){
      const t=trace(sku,events,m,confirmedAtMs);
      emitted+=t.receiptHistory.receipts.length+t.returns.length+t.receiptHistory.supplierReturnHistory.returns.length;
      if(emitted>10000)return fail();
      traces.push(t);
    }
  });
  return {physical,traces,receiptAllocation:'unproven' as const,financialCoverage:'unavailable' as const};
}
