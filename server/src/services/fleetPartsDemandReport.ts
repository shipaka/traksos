import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden} from '../http/router.ts';
import type {AuthUser} from '../http/router.ts';
import {sheetContent,type SheetContent,type SheetScope} from './fleetInspectionSheet.ts';
import {planFleetPartsDemand,type CatalogMatch,type InventorySnapshot} from '../domain/fleetPartsDemand.ts';
const id=z.string().uuid().transform(v=>v.toLowerCase());
const request=z.object({organizationId:id,vehicleId:id,sheetId:id,version:z.number().int().min(1).max(100)}).strict();
export type PartsDemandRequest=z.infer<typeof request>;
type Request=PartsDemandRequest;
// Canonical adapters only. Each must query the same transaction, authorize
// current membership and vehicle scope, and never trust HTTP-supplied stock.
export interface FleetPartsDemandSource{
  readConfirmedSheet(q:Queryable,actor:AuthUser,s:Request):Promise<{
    scope:SheetScope;version:number;state:'confirmed'|'draft';latest:boolean;content:SheetContent}>;
  matchCatalog(q:Queryable,actor:AuthUser,s:Request,parts:SheetContent['parts']):Promise<readonly CatalogMatch[]>;
  readOwnStock(q:Queryable,actor:AuthUser,organizationId:string,skuIds:readonly string[]):Promise<{
    organizationId:string;source:'own_fleet_warehouse';inventory:InventorySnapshot}>;
}
export class FleetPartsDemandReport{
  constructor(private readonly db:Db,private readonly source?:FleetPartsDemandSource,private readonly clock:()=>number=Date.now){}
  async read(actor:AuthUser,input:unknown){
    if(!this.source||actor.status!=='active'||!id.safeParse(actor.id).success)throw forbidden();
    const p=request.safeParse(input);if(!p.success)throw bad('invalid_parts_demand_request');
    return this.db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read read only');
      return this.readInTransaction(q,actor,p.data);
    });
  }
  // Internal caller must hold a repeatable-read transaction; never call
  // with an unscoped HTTP-provided snapshot.
  async readInTransaction(q:Queryable,actor:AuthUser,input:unknown){
      if(!this.source||actor.status!=='active'||!id.safeParse(actor.id).success)throw forbidden();
      const p=request.safeParse(input);if(!p.success)throw bad('invalid_parts_demand_request');
      const req=p.data,source=this.source;
      const scope={organizationId:req.organizationId,vehicleId:req.vehicleId,sheetId:req.sheetId};
      const sheet=await source.readConfirmedSheet(q,actor,req);
      if(sheet.scope.organizationId!==scope.organizationId||sheet.scope.vehicleId!==scope.vehicleId||
        sheet.scope.sheetId!==scope.sheetId)throw forbidden();
      if(sheet.version!==req.version||sheet.state!=='confirmed'||!sheet.latest)throw conflict('inspection_not_current_confirmed');
      const content=sheetContent.safeParse(sheet.content);if(!content.success)throw conflict('inspection_history_invalid');
      const matches=await source.matchCatalog(q,actor,req,content.data.parts);
      const lines=content.data.parts.map(p=>({lineId:p.lineId,defectId:p.defectId,assembly:p.assembly,
        partNumber:p.partNumber,quantity:p.quantity,compatibility:p.compatibility.status}));
      // Validate catalog mappings before requesting stock. No foreign or
      // unverified candidate IDs may be passed to the inventory adapter.
      try{planFleetPartsDemand(lines,matches,{kind:'unavailable'},this.clock());}
      catch{throw conflict('invalid_parts_demand_snapshot');}
      const skuIds=[...new Set(matches.map(m=>m.skuId))].sort();
      const stock=skuIds.length?await source.readOwnStock(q,actor,scope.organizationId,skuIds):
        {organizationId:scope.organizationId,source:'own_fleet_warehouse' as const,inventory:{kind:'unavailable' as const}};
      if(stock.organizationId!==scope.organizationId||stock.source!=='own_fleet_warehouse')throw forbidden();
      try{
        return {scope,version:req.version,plan:planFleetPartsDemand(lines,matches,stock.inventory,this.clock())};
      }catch{throw conflict('invalid_parts_demand_snapshot');}
  }
}
