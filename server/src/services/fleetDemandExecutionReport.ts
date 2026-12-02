import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,type AuthUser} from '../http/router.ts';
import {reconcileFleetDemand,type DemandScope,type DemandExecutionInput} from '../domain/fleetDemandExecution.ts';
const id=z.string().uuid().transform(v=>v.toLowerCase());
const request=z.object({organizationId:id,vehicleId:id,sheetId:id,version:z.number().int().min(1).max(100),skuId:id,demandRef:id}).strict();
// The canonical source must resolve the exact current confirmed revision,
// aggregate verified SKU lines, read the full own-stock projection and all
// matching procurement projections in one transaction. Unknown/incomplete
// coverage MUST be null, never an empty list. No supplier stock.
// Must authorize aggregate visibility independently from price visibility;
// projections are not returned to callers. Previous revisions require
// explicit reconciliation of outstanding issues, reservations and purchases.
export interface FleetDemandExecutionSource{
  read(q:Queryable,actor:AuthUser,scope:DemandScope):Promise<DemandExecutionInput>;
}
export class FleetDemandExecutionReport{
  constructor(private readonly db:Db,private readonly source?:FleetDemandExecutionSource){}
  private guard(actor:AuthUser,input:unknown){
    if(!this.source||actor.status!=='active'||!id.safeParse(actor.id).success)throw forbidden();
    const p=request.safeParse(input);if(!p.success)throw bad('invalid_demand_execution_request');
    return {source:this.source,s:p.data};
  }
  async read(actor:AuthUser,input:unknown){
    this.guard(actor,input);
    return this.db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read read only');
      return this.readInTransaction(q,actor,input);
    });
  }
  async readInTransaction(q:Queryable,actor:AuthUser,input:unknown){
    const {source,s}=this.guard(actor,input);
    const snapshot=await source.read(q,actor,s);
    if(Object.entries(s).some(([k,v])=>snapshot.scope[k as keyof DemandScope]!==v))throw forbidden();
    try{return reconcileFleetDemand(snapshot);}
    catch{throw conflict('invalid_demand_execution_snapshot');}
  }
}
// Precondition for a NEW draft only. This check is not sufficient by itself
// for concurrency. The writing caller MUST hold the common organization/SKU
// and demand locks, recompute under them, and append within the same tx.
// Never trust the read-only preview or a client-provided report.
export function assertAdditionalPurchase(report:ReturnType<typeof reconcileFleetDemand>,quantity:number){
  if(!Number.isSafeInteger(quantity)||quantity<1)throw bad('invalid_purchase_quantity');
  if(report.status!=='shortfall'||report.maxAdditionalPurchase===null||quantity>report.maxAdditionalPurchase)
    throw conflict('demand_purchase_not_available');
}
