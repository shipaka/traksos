import {randomUUID} from 'node:crypto';
import {lockFleetDemandMutation} from './fleetDemandMutationGate.ts';
import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,notFound,type AuthUser} from '../http/router.ts';
import {sheetContent,type SheetContent} from './fleetInspectionSheet.ts';
import {FleetPartsDemandReport,type FleetPartsDemandSource,type PartsDemandRequest} from './fleetPartsDemandReport.ts';
import type {FleetOwnStockStore} from './fleetOwnStockStore.ts';
import {buildFleetProcurementDraft,type VerifiedDemandRef} from '../domain/fleetProcurementDraft.ts';
import type {CatalogMatch} from '../domain/fleetPartsDemand.ts';

const id=z.string().uuid().transform(v=>v.toLowerCase());
const scopeSchema=z.object({organizationId:id,vehicleId:id,sheetId:id,version:z.number().int().min(1).max(100)}).strict();
const binding=scopeSchema.extend({lineId:id,skuId:id,basis:z.string().trim().min(1).max(2000)}).strict();
const selection=z.object({skuId:id,lineId:id,quantity:z.number().int().min(1).max(1000000),unitPriceKopecks:z.number().int().safe().positive()}).strict();
const preview=scopeSchema.extend({selected:z.array(selection).min(1).max(100),reason:z.string().trim().min(1).max(2000)}).strict();
type Binding=z.infer<typeof binding>;
type SheetRow={revision:number;state:'draft'|'confirmed';content:unknown};
type Catalog={sku_id:string;article_key:string;brand:string;article:string;reference_id:string};
type MatchRow={line_id:string;sku_id:string;demand_ref:string};
const args=(s:PartsDemandRequest)=>[s.organizationId,s.vehicleId,s.sheetId,s.version];
const scope=(s:PartsDemandRequest)=>({organizationId:s.organizationId,vehicleId:s.vehicleId,sheetId:s.sheetId});
const key=(v:string)=>v.trim().replace(/\s+/g,' ').toLocaleUpperCase('ru-RU');

// One explicit authorization gate, not inferred from global roles. Read
// must work in repeatable-read read-only. Bind must lock organization and
// current membership and independently verify this vehicle, exact part and
// SKU compatibility; basis text is not proof. Preview requires separate
// procurement permission and read access to sheet, catalog and own stock.
export interface FleetSheetDemandAuthorization{
  read(q:Queryable,actor:AuthUser,s:PartsDemandRequest):Promise<void>;
  bind(q:Queryable,actor:AuthUser,s:Binding,part:SheetContent['parts'][number],catalog:Catalog):Promise<void>;
  beginBind(q:Queryable,actor:AuthUser,s:PartsDemandRequest):Promise<void>;
  preview(q:Queryable,actor:AuthUser,s:PartsDemandRequest):Promise<void>;
}
export class FleetSheetDemandSource implements FleetPartsDemandSource{
  constructor(private readonly db:Db,private readonly stock:FleetOwnStockStore,
    private readonly acl?:FleetSheetDemandAuthorization){}
  private guard(actor:AuthUser){
    if(!this.acl||actor.status!=='active'||!id.safeParse(actor.id).success)throw forbidden();
    return this.acl;
  }
  private async latest(q:Queryable,s:PartsDemandRequest){
    const row=await q.one<SheetRow>(`select revision,state,content from fleet_inspection_sheet_revisions
      where organization_id=$1 and vehicle_id=$2 and sheet_id=$3 order by revision desc limit 1`,
      args(s).slice(0,3));
    if(!row)throw notFound('Ведомость не найдена');
    const content=sheetContent.safeParse(row.content);
    if(!content.success)throw conflict('inspection_history_invalid');
    if(row.revision!==s.version||row.state!=='confirmed')throw conflict('inspection_not_current_confirmed');
    return content.data;
  }
  async readConfirmedSheet(q:Queryable,actor:AuthUser,s:PartsDemandRequest){
    await this.guard(actor).read(q,actor,s);
    return {scope:scope(s),version:s.version,state:'confirmed' as const,latest:true,content:await this.latest(q,s)};
  }
  private async matches(q:Queryable,s:PartsDemandRequest){
    return q.query<MatchRow>(`select m.line_id,m.sku_id,m.demand_ref
      from fleet_sheet_part_matches m join fleet_own_catalog c
        on c.organization_id=m.organization_id and c.sku_id=m.sku_id
      join shop_catalog_entries r on r.id=c.reference_id
      where m.organization_id=$1 and m.vehicle_id=$2 and m.sheet_id=$3 and m.sheet_version=$4
        and r.reviewed and r.brand=c.brand and r.article=c.article and r.name=c.name
      order by m.line_id limit 101`,args(s));
  }
  async matchCatalog(q:Queryable,actor:AuthUser,s:PartsDemandRequest,parts:SheetContent['parts']):Promise<readonly CatalogMatch[]>{
    await this.guard(actor).read(q,actor,s);
    const rows=await this.matches(q,s);
    if(rows.length>100||rows.some(r=>!parts.some(p=>p.lineId===r.line_id&&p.compatibility.status==='verified')))
      throw conflict('invalid_sheet_match_history');
    return rows.map(r=>({lineId:r.line_id,skuId:r.sku_id,unit:'piece',verified:true}));
  }
  async readOwnStock(q:Queryable,actor:AuthUser,organizationId:string,skuIds:readonly string[]){
    this.guard(actor);
    return this.stock.readOwnStock(q,actor,organizationId,skuIds);
  }
  async bind(actor:AuthUser,input:unknown){
    const acl=this.guard(actor),p=binding.safeParse(input);
    if(!p.success)throw bad('invalid_sheet_part_binding');
    const s=p.data,params=args(s);
    return this.db.tx(async q=>{
      await lockFleetDemandMutation(q,s.organizationId);
      await acl.beginBind(q,actor,s);await acl.read(q,actor,s);
      // Serialize bindings and sheet revision writes on the same stream.
      if(!await q.one('select sheet_id from fleet_inspection_sheets where organization_id=$1 and vehicle_id=$2 and sheet_id=$3 for update',params.slice(0,3)))
        throw notFound();
      const content=await this.latest(q,s),part=content.parts.find(p=>p.lineId===s.lineId);
      if(!part||part.compatibility.status!=='verified'||!part.partNumber)throw conflict('part_compatibility_unverified');
      const catalog=await q.one<Catalog>(`select c.sku_id,c.article_key,c.brand,c.article,c.reference_id
        from fleet_own_catalog c join shop_catalog_entries r on r.id=c.reference_id
        where c.organization_id=$1 and c.sku_id=$2 and r.reviewed
          and r.brand=c.brand and r.article=c.article and r.name=c.name for share of c,r`,[s.organizationId,s.skuId]);
      if(!catalog||catalog.article_key!==key(part.partNumber))throw conflict('catalog_part_mismatch');
      await acl.bind(q,actor,s,part,catalog);
      const old=await q.one<MatchRow&{basis:string}>(`select line_id,sku_id,demand_ref,basis from fleet_sheet_part_matches
        where organization_id=$1 and vehicle_id=$2 and sheet_id=$3 and sheet_version=$4 and line_id=$5`,[...params,s.lineId]);
      if(old){
        if(old.sku_id!==s.skuId||old.basis!==s.basis)throw conflict('sheet_part_already_bound');
        return {scope:scope(s),version:s.version,lineId:s.lineId,skuId:s.skuId,demandRef:old.demand_ref,replayed:true};
      }
      const existing=await q.one<{demand_ref:string}>(`select demand_ref from fleet_sheet_demand_refs
        where organization_id=$1 and vehicle_id=$2 and sheet_id=$3 and sheet_version=$4 and sku_id=$5`,[...params,s.skuId]);
      const demandRef=existing?.demand_ref??randomUUID();
      if(!existing)await q.query(`insert into fleet_sheet_demand_refs(organization_id,vehicle_id,sheet_id,sheet_version,sku_id,demand_ref)
        values($1,$2,$3,$4,$5,$6)`,[...params,s.skuId,demandRef]);
      await q.query(`insert into fleet_sheet_part_matches(organization_id,vehicle_id,sheet_id,sheet_version,line_id,sku_id,demand_ref,basis,verified_by)
        values($1,$2,$3,$4,$5,$6,$7,$8,$9)`,[...params,s.lineId,s.skuId,demandRef,s.basis,actor.id.toLowerCase()]);
      return {scope:scope(s),version:s.version,lineId:s.lineId,skuId:s.skuId,demandRef,replayed:false};
    });
  }
  async preview(actor:AuthUser,input:unknown){
    const acl=this.guard(actor),p=preview.safeParse(input);
    if(!p.success)throw bad('invalid_procurement_preview');
    const {selected,reason,...s}=p.data;
    return this.db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read read only');
      await acl.preview(q,actor,s);
      const report=await new FleetPartsDemandReport(this.db,this).readInTransaction(q,actor,s);
      const rows=await this.matches(q,s);
      const refs:VerifiedDemandRef[]=[];
      for(const item of report.plan.items){
        if(item.status!=='shortfall'||item.shortfall===null||item.shortfall===0)continue;
        const matching=rows.filter(r=>r.sku_id===item.skuId);
        const distinct=new Set(matching.map(r=>r.demand_ref));
        if(distinct.size!==1||matching.length!==item.lineIds.length||
          item.lineIds.some(id=>!matching.some(r=>r.line_id===id)))throw conflict('invalid_sheet_demand_refs');
        refs.push({skuId:item.skuId,demandRef:matching[0].demand_ref,maxQuantity:item.shortfall});
      }
      try{return buildFleetProcurementDraft({...s,plan:report.plan},refs,selected,reason);}
      catch{throw conflict('invalid_procurement_draft_selection');}
    });
  }
}
