import type {projectFleetOwnStock} from './fleetOwnStock.ts';
import type {projectFleetProcurement} from './fleetProcurement.ts';
type Stock=ReturnType<typeof projectFleetOwnStock>;
type Purchase=ReturnType<typeof projectFleetProcurement>;
export type DemandScope={organizationId:string;vehicleId:string;sheetId:string;version:number;skuId:string;demandRef:string};
export type DemandExecutionInput={scope:DemandScope;required:number;current:boolean;
  stock:Stock|null;procurements:readonly Purchase[]|null;
  // false means predecessor revisions / prior repairs have not been reconciled.
  predecessorReconciled:boolean};
const uint=(n:number)=>Number.isSafeInteger(n)&&n>=0;
const text=(v:unknown):v is string=>typeof v==='string'&&v.trim().length>0;
const fail=():never=>{throw Error('invalid_demand_execution_snapshot');};
const plus=(a:number,b:number)=>{const n=a+b;if(!uint(n))fail();return n;};
export function reconcileFleetDemand(input:DemandExecutionInput){
  const {scope:s,required,current,stock,procurements,predecessorReconciled}=input;
  if(![s.organizationId,s.vehicleId,s.sheetId,s.skuId,s.demandRef].every(text)||!uint(s.version)||s.version<1||
    !uint(required)||required<1||typeof current!=='boolean'||typeof predecessorReconciled!=='boolean')fail();
  let reservedForDemand:number|null=null,netIssued:number|null=null,freeStock:number|null=null;
  if(stock){
    if(stock.organizationId!==s.organizationId||stock.skuId!==s.skuId)fail();
    if(stock.initialized){
      if(stock.onHand===null||stock.reserved===null||stock.available===null||!uint(stock.onHand)||!uint(stock.reserved)||
        stock.reserved>stock.onHand||stock.available!==stock.onHand-stock.reserved)fail();
      const reservationIds=new Set<string>(),issueIds=new Set<string>();
      const all=new Map(stock.reservations.map(r=>[r.id,r]));
      if(all.size!==stock.reservations.length)fail();
      let allReserved=0,ownReserved=0,issued=0;
      for(const r of stock.reservations){
        if(!text(r.id)||!uint(r.remaining)||!uint(r.issued)||!uint(r.released))fail();
        allReserved=plus(allReserved,r.remaining);
        if(r.demandRef===s.demandRef){
          if(r.vehicleId!==s.vehicleId)fail();
          reservationIds.add(r.id);ownReserved=plus(ownReserved,r.remaining);
        }
      }
      if(allReserved!==stock.reserved)fail();
      const gross=new Map<string,number>();
      for(const i of stock.issues){
        const r=all.get(i.reservationId);
        if(!r)return fail();
        if(i.vehicleId!==r.vehicleId||!text(i.id)||issueIds.has(i.id)||!uint(i.quantity)||i.quantity<1||
          !uint(i.returned)||i.returned>i.quantity)fail();
        issueIds.add(i.id);gross.set(r.id,plus(gross.get(r.id)??0,i.quantity));
        if(reservationIds.has(r.id))issued=plus(issued,i.quantity-i.returned);
      }
      if(stock.reservations.some(r=>(gross.get(r.id)??0)!==r.issued))fail();
      reservedForDemand=ownReserved;netIssued=issued;freeStock=stock.available;
    }
  }
  let pendingApproval:number|null=null,approvedIncoming:number|null=null,draftQuantity:number|null=null;
  if(procurements!==null){
    if(procurements.length>1000)fail();
    const seen=new Set<string>();let waiting=0,incoming=0,drafts=0;
    for(const p of procurements){
      if(p.organizationId!==s.organizationId||!text(p.requestId)||seen.has(p.requestId)||
        !['draft','submitted','approved','partially_received','received','closed_short','rejected','cancelled'].includes(p.state))fail();
      seen.add(p.requestId);
      const matching=p.lines.filter(l=>l.demandRef===s.demandRef);
      if(matching.length>1)fail();
      for(const l of matching){
        if(l.skuId!==s.skuId||!uint(l.quantity)||l.quantity<1||!uint(l.receivedQuantity)||
          l.receivedQuantity>l.quantity||l.remainingQuantity!==l.quantity-l.receivedQuantity)fail();
        if(p.state==='draft'||p.state==='submitted'){
          if(l.receivedQuantity!==0)fail();
          if(p.state==='draft')drafts=plus(drafts,l.remainingQuantity);
          else waiting=plus(waiting,l.remainingQuantity);
        }else if(p.state==='approved'||p.state==='partially_received'){
          incoming=plus(incoming,l.remainingQuantity);
        }
      }
    }
    pendingApproval=waiting;approvedIncoming=incoming;draftQuantity=drafts;
  }
  const known=reservedForDemand!==null&&netIssued!==null&&freeStock!==null&&pendingApproval!==null&&approvedIncoming!==null;
  const covered=known?plus(netIssued!,reservedForDemand!):null;
  const remaining=covered===null?null:Math.max(0,required-covered);
  const uncoveredAfterStock=remaining===null?null:Math.max(0,remaining-freeStock!);
  const commitments=known?plus(pendingApproval!,approvedIncoming!):null;
  // Pending approvals are counted conservatively: avoid preparing a second
  // request until the first is rejected/cancelled or the demand changes.
  const uncommitted=uncoveredAfterStock===null?null:Math.max(0,uncoveredAfterStock-commitments!);
  const overcommitted=known?Math.max(0,plus(covered!,commitments!)-required):null;
  const status=!current?'stale_revision':!predecessorReconciled?'predecessor_unreconciled':!known?'unknown':
    overcommitted!>0?'overcommitted':remaining===0?'covered':uncommitted===0?'planned':'shortfall';
  return {scope:s,required,status,netIssued,reservedForDemand,freeStock,pendingApproval,approvedIncoming,draftQuantity,
    remaining,uncoveredAfterStock,uncommitted,overcommitted,
    // Existing drafts require review before another draft is created.
    maxAdditionalPurchase:status==='shortfall'&&draftQuantity===0?uncommitted:0,
    purchaseCreated:false as const,reservationCreated:false as const,
    repairConfirmed:false as const};
}
