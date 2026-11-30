import {reconcileFleetDemand,type DemandExecutionInput,type DemandScope} from './fleetDemandExecution.ts';
type Stock=DemandExecutionInput['stock'];
type Purchases=DemandExecutionInput['procurements'];
export type DemandPriority='critical'|'urgent'|'routine'|'unclassified';
export type SharedDemand={scope:DemandScope;required:number;current:boolean;predecessorReconciled:boolean;
  priority:DemandPriority;dueMs:number|null;reportedAtMs:number};
export type SharedSkuInput={skuId:string;stock:Stock;procurements:Purchases;demands:readonly SharedDemand[];
  // True only when ALL current outstanding demand for this SKU is visible.
  complete:boolean};
export type SharedDemandInput={organizationId:string;asOfMs:number;complete:boolean;groups:readonly SharedSkuInput[]};
const rank={critical:0,urgent:1,routine:2,unclassified:3} as const;
const uint=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0;
const text=(v:unknown):v is string=>typeof v==='string'&&v.trim().length>0;
const fail=():never=>{throw Error('invalid_shared_demand_snapshot');};
const add=(a:number,b:number)=>{const n=a+b;if(!uint(n))fail();return n;};
export function planFleetSharedDemand(input:SharedDemandInput){
  const {organizationId,asOfMs,groups}=input;
  if(!text(organizationId)||!uint(asOfMs)||typeof input.complete!=='boolean'||groups.length>1000)fail();
  const skuIds=new Set<string>(),refs=new Set<string>(),sheetSku=new Set<string>();
  let rowCount=0;
  const items=groups.map(g=>{
    if(!text(g.skuId)||skuIds.has(g.skuId)||typeof g.complete!=='boolean'||!g.demands.length)fail();
    skuIds.add(g.skuId);
    rowCount+=g.demands.length;if(rowCount>5000)fail();
    if(g.stock&&(g.stock.organizationId!==organizationId||g.stock.skuId!==g.skuId))fail();
    const rows=g.demands.map(d=>{
      const s=d.scope,identity=JSON.stringify([s.vehicleId,s.sheetId,s.version,s.skuId]);
      if(s.organizationId!==organizationId||s.skuId!==g.skuId||refs.has(s.demandRef)||sheetSku.has(identity)||
        !Object.prototype.hasOwnProperty.call(rank,d.priority)||!uint(d.reportedAtMs)||d.reportedAtMs>asOfMs||
        (d.dueMs!==null&&!uint(d.dueMs)))fail();
      refs.add(s.demandRef);sheetSku.add(identity);
      const r=reconcileFleetDemand({scope:s,required:d.required,current:d.current,predecessorReconciled:d.predecessorReconciled,
        stock:g.stock,procurements:g.procurements});
      return {...r,priority:d.priority,dueMs:d.dueMs,reportedAtMs:d.reportedAtMs,
        overdue:d.dueMs!==null&&d.dueMs<asOfMs&&r.remaining!==0};
    }).sort((a,b)=>rank[a.priority]-rank[b.priority]||
      (a.dueMs??Number.MAX_SAFE_INTEGER)-(b.dueMs??Number.MAX_SAFE_INTEGER)||
      a.reportedAtMs-b.reportedAtMs||a.scope.demandRef.localeCompare(b.scope.demandRef));
    const complete=input.complete&&g.complete&&g.stock!==null&&g.stock.initialized&&g.procurements!==null&&
      rows.every(r=>!['unknown','overcommitted','stale_revision','predecessor_unreconciled'].includes(r.status));
    const free=g.stock?.available??null;
    let available=complete?free:null,totalRequired=0,totalRemaining=0,totalCommitted=0,totalShortfall=0;
    const planned=rows.map(r=>{
      totalRequired=add(totalRequired,r.required);
      if(!complete||available===null||r.remaining===null||r.pendingApproval===null||r.approvedIncoming===null)
        return {...r,suggestedStock:null,additionalShortfall:null,additionalDraftCandidate:null};
      // Pending and approved quantities belong to this demand; only the
      // remaining gap competes for the ONE common unreserved stock pool.
      const committed=add(r.pendingApproval,r.approvedIncoming);
      const gap=Math.max(0,r.remaining-committed);
      const suggestedStock=Math.min(gap,available);
      available-=suggestedStock;
      const additionalShortfall=gap-suggestedStock;
      totalRemaining=add(totalRemaining,r.remaining);
      totalCommitted=add(totalCommitted,committed);
      totalShortfall=add(totalShortfall,additionalShortfall);
      return {...r,suggestedStock,additionalShortfall,
        additionalDraftCandidate:r.draftQuantity===0?additionalShortfall:0};
    });
    // Do not expose per-demand standalone maxAdditionalPurchase as a
    // permission: it assumes each demand sees the whole free stock pool.
    const demands=planned.map(({maxAdditionalPurchase:_max,...r})=>r);
    return {skuId:g.skuId,complete,freeStock:free,required:totalRequired,
      remaining:complete?totalRemaining:null,committedIncoming:complete?totalCommitted:null,
      suggestedStock:complete&&free!==null&&available!==null?free-available:null,
      unallocatedStock:complete?available:null,additionalShortfall:complete?totalShortfall:null,
      blockedDemandCount:rows.filter(r=>['unknown','overcommitted','stale_revision','predecessor_unreconciled'].includes(r.status)).length,
      demands};
  }).sort((a,b)=>a.skuId.localeCompare(b.skuId));
  return {organizationId,asOfMs,complete:input.complete&&items.every(i=>i.complete),
    skuCount:items.length,demandCount:rowCount,items,
    reservationCreated:false as const,purchaseCreated:false as const,roadworthinessAssessed:false as const};
}
