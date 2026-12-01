import type {Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,notFound,type AuthUser} from '../http/router.ts';
import type {StockScope} from '../domain/fleetOwnStock.ts';
import type {StockAction} from './fleetOwnStockStore.ts';
import type {ProcurementScope,PurchaseLine,projectFleetProcurement} from '../domain/fleetProcurement.ts';
import {reconcileFleetDemand,type DemandExecutionInput} from '../domain/fleetDemandExecution.ts';
import {assertAdditionalPurchase} from './fleetDemandExecutionReport.ts';
type Projection=ReturnType<typeof projectFleetProcurement>;
// Same first lock as #345 lockOrg. All writers of demand, stock and
// procurement must use it before actor/account/stream locks. Coarse by
// organization deliberately: handles a multi-SKU purchase without cycles.
// READ COMMITTED is essential: a waiting transaction must read the winner's
// committed events after acquiring the lock, not an earlier snapshot.
export async function lockFleetDemandMutation(q:Queryable,organizationId:string){
  await q.query('set transaction isolation level read committed');
  if(!await q.one('select id from fleet_organizations where id=$1 for update',[organizationId]))throw notFound();
}
export interface DemandMutationSource{
  // Resolve by canonical reference, not client vehicle/sheet/quantity.
  // Read ALL matching requests and complete stock projection in this tx,
  // plus actual current revision and predecessor reconciliation. Verify
  // aggregate access and business-specific rights. No remote calls.
  readByRef(q:Queryable,actor:AuthUser,organizationId:string,skuId:string,demandRef:string):Promise<DemandExecutionInput>;
}
export type IssuingReservation={id:string;vehicleId:string;demandRef:string;remaining:number;issued:number;released:number};
export interface DemandMutationGuard{
  issue?(q:Queryable,actor:AuthUser,s:StockScope,a:Extract<StockAction,{kind:'issued'}>,reservation:IssuingReservation):Promise<void>;
  reserve(q:Queryable,actor:AuthUser,s:StockScope,a:Extract<StockAction,{kind:'reserved'}>):Promise<void>;
  purchase(q:Queryable,actor:AuthUser,s:ProcurementScope,previous:Projection|null,lines:readonly PurchaseLine[]):Promise<void>;
}
export class FleetDemandMutationGate implements DemandMutationGuard{
  constructor(private readonly source?:DemandMutationSource){}
  private async input(q:Queryable,actor:AuthUser,org:string,sku:string,ref:string){
    if(!this.source||actor.status!=='active')throw forbidden();
    const snapshot=await this.source.readByRef(q,actor,org,sku,ref);
    if(snapshot.scope.organizationId!==org||snapshot.scope.skuId!==sku||snapshot.scope.demandRef!==ref)throw forbidden();
    if(snapshot.procurements===null||snapshot.stock===null)throw conflict('demand_coverage_unknown');
    return snapshot;
  }
  private report(input:DemandExecutionInput){
    try{return reconcileFleetDemand(input);}
    catch{throw conflict('invalid_demand_execution_snapshot');}
  }
  async reserve(q:Queryable,actor:AuthUser,s:StockScope,a:Extract<StockAction,{kind:'reserved'}>){
    const snapshot=await this.input(q,actor,s.organizationId,s.skuId,a.demandRef);
    if(snapshot.scope.vehicleId!==a.vehicleId)throw forbidden();
    const r=this.report(snapshot);
    if(['stale_revision','predecessor_unreconciled','unknown','overcommitted'].includes(r.status)||
      r.remaining===null||r.freeStock===null||r.pendingApproval===null||r.approvedIncoming===null)
      throw conflict('demand_reservation_not_available');
    // Keep already pending purchases visible, not double-allocate demand.
    // Drafts alone are not stock reservations; their submission rechecks.
    const cap=Math.min(r.freeStock,Math.max(0,r.remaining-r.pendingApproval-r.approvedIncoming));
    if(!Number.isSafeInteger(a.quantity)||a.quantity<1||a.quantity>cap)throw conflict('demand_reservation_not_available');
  }
  async issue(q:Queryable,actor:AuthUser,s:StockScope,a:Extract<StockAction,{kind:'issued'}>,reservation:IssuingReservation){
    const snapshot=await this.input(q,actor,s.organizationId,s.skuId,reservation.demandRef);
    if(snapshot.scope.vehicleId!==reservation.vehicleId||reservation.id!==a.reservationId)throw forbidden();
    const r=this.report(snapshot),live=snapshot.stock!.reservations.find(v=>v.id===reservation.id);
    if(!live||live.vehicleId!==reservation.vehicleId||live.demandRef!==reservation.demandRef||
      live.remaining!==reservation.remaining||live.issued!==reservation.issued||live.released!==reservation.released)
      throw conflict('demand_issue_snapshot_changed');
    if(['stale_revision','predecessor_unreconciled','unknown','overcommitted'].includes(r.status)||
      r.netIssued===null||r.reservedForDemand===null||!Number.isSafeInteger(a.quantity)||
      a.quantity<1||a.quantity>live.remaining||r.netIssued+a.quantity>r.required)
      throw conflict('demand_issue_not_available');
    // No new reserve, purchase, or accounting entry. Only move the existing
    // reservation from reserved to issued using the caller's single stream.
  }
  async purchase(q:Queryable,actor:AuthUser,s:ProcurementScope,previous:Projection|null,lines:readonly PurchaseLine[]){
    if(!lines.length||lines.length>100||new Set(lines.map(l=>l.skuId)).size!==lines.length||
      new Set(lines.map(l=>l.demandRef)).size!==lines.length)throw bad('invalid_purchase_lines');
    if(previous&&(previous.organizationId!==s.organizationId||previous.requestId!==s.requestId||
      !['draft','submitted'].includes(previous.state)))throw conflict('purchase_not_editable');
    for(const l of [...lines].sort((a,b)=>a.skuId.localeCompare(b.skuId))){
      const snapshot=await this.input(q,actor,s.organizationId,l.skuId,l.demandRef);
      // Validate complete snapshot BEFORE excluding the current request.
      this.report(snapshot);
      const all=snapshot.procurements!;
      const old=all.find(p=>p.requestId===s.requestId);
      const priorLine=previous?.lines.find(p=>p.demandRef===l.demandRef);
      if(priorLine&&(!old||old.version!==previous!.version||old.state!==previous!.state||
        !old.lines.some(p=>p.demandRef===l.demandRef&&p.skuId===l.skuId&&p.quantity===priorLine.quantity)))
        throw conflict('demand_purchase_snapshot_changed');
      if(!priorLine&&old)throw conflict('demand_purchase_snapshot_changed');
      // Replacing own draft or promoting own submitted request must not
      // count its previous commitment twice. All other requests remain.
      const r=this.report({...snapshot,procurements:all.filter(p=>p.requestId!==s.requestId)});
      assertAdditionalPurchase(r,l.quantity);
    }
  }
}
