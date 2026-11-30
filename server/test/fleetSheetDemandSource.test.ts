import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import type {AuthUser} from '../src/http/router.ts';
import {FleetSheetDemandSource,type FleetSheetDemandAuthorization} from '../src/services/fleetSheetDemandSource.ts';
import type {FleetOwnStockStore} from '../src/services/fleetOwnStockStore.ts';
import {FleetPartsDemandReport} from '../src/services/fleetPartsDemandReport.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor:AuthUser={id:id(1),phone:'',name:null,roles:['client'],status:'active',owner_id:null};
const s={organizationId:id(2),vehicleId:id(3),sheetId:id(4),version:1},skuId=id(5),lineId=id(6),defectId=id(7);
const content={inspectionAtMs:1,defects:[{defectId,recommendedWork:'Замена',photoIds:[]}],parts:[
  {lineId,defectId,assembly:'Узел',partNumber:'001-A',quantity:7,compatibility:{status:'verified',basis:'Проверено'}}]};
const code=(c:string)=>(e:unknown)=>typeof e==='object'&&e!==null&&'code' in e&&e.code===c;
function fixture(){
  let rev=1,matched:any=null,ref:string|null=null,denied=false,verified=false;
  const q={
    async query(sql:string,p:unknown[]=[]){
      if(sql.startsWith('set transaction'))return [];
      assert.equal(p[0],s.organizationId);
      if(sql.includes('from fleet_sheet_part_matches m'))return matched?[matched]:[];
      if(sql.includes('insert into fleet_sheet_demand_refs')){ref=String(p[5]);return [];}
      if(sql.includes('insert into fleet_sheet_part_matches')){matched={line_id:p[4],sku_id:p[5],demand_ref:p[6],basis:p[7]};return [];}
      throw Error(sql);
    },
    async one(sql:string,p:unknown[]){
      assert.equal(p[0],s.organizationId);
      if(sql.includes('from fleet_organizations'))return {id:s.organizationId};
      if(sql.includes('from fleet_inspection_sheets'))return {sheet_id:s.sheetId};
      if(sql.includes('from fleet_inspection_sheet_revisions'))return {revision:rev,state:'confirmed',content};
      if(sql.includes('from fleet_own_catalog'))return p[1]===skuId?{sku_id:skuId,article_key:'001-A',brand:'Brand',article:'001-A',reference_id:id(8)}:null;
      if(sql.includes('from fleet_sheet_part_matches'))return matched;
      if(sql.includes('from fleet_sheet_demand_refs'))return ref?{demand_ref:ref}:null;
      throw Error(sql);
    }
  } as unknown as Queryable;
  const db={tx:async<T>(fn:(q:Queryable)=>Promise<T>)=>fn(q)} as Db;
  const check=(tx:Queryable,a:AuthUser,scope:typeof s)=>{assert.equal(tx,q);assert.equal(a.id,actor.id);assert.equal(scope.organizationId,s.organizationId);if(denied)throw Object.assign(Error(),{code:'forbidden'});};
  const acl:FleetSheetDemandAuthorization={
    async read(tx,a,scope){check(tx,a,scope);},
    async beginBind(tx,a,scope){check(tx,a,scope);},
    async bind(tx,a,scope){check(tx,a,scope);if(!verified)throw Object.assign(Error(),{code:'forbidden'});},
    async preview(tx,a,scope){check(tx,a,scope);},
  };
  const stock={async readOwnStock(tx:Queryable,a:AuthUser,org:string,ids:readonly string[]){
    assert.equal(tx,q);assert.equal(a.id,actor.id);assert.equal(org,s.organizationId);assert.deepEqual(ids,[skuId]);
    return {organizationId:org,source:'own_fleet_warehouse',inventory:{kind:'available',observedAtMs:1,balances:[{skuId,onHand:5,reserved:2,unit:'piece'}]}};
  }} as unknown as FleetOwnStockStore;
  const source=new FleetSheetDemandSource(db,stock,acl);
  return {source,report:new FleetPartsDemandReport(db,source),db,stock,verify:()=>{verified=true;},revoke:()=>{denied=true;},revise:()=>{rev=2;}};
}
const bind={...s,lineId,skuId,basis:'Механик проверил'};
const preview={...s,selected:[{skuId,lineId:id(9),quantity:4,unitPriceKopecks:100}],reason:'Закупка'};
test('verified binding links sheet, stock report and draft preview with stable ref',async()=>{
  const f=fixture();assert.equal((await f.report.read(actor,s)).plan.unmatched.length,1);
  await assert.rejects(f.source.bind(actor,bind),code('forbidden'));
  f.verify();
  const r=await f.source.bind(actor,bind);
  assert.equal((await f.source.bind(actor,bind)).demandRef,r.demandRef);
  assert.equal((await f.report.read(actor,s)).plan.items[0].shortfall,4);
  const draft=await f.source.preview(actor,preview);
  assert.equal(draft.action.lines[0].demandRef,r.demandRef);assert.equal(draft.totalKopecks,400);assert.equal(draft.purchaseCreated,false);
  await assert.rejects(f.source.preview(actor,{...preview,selected:[{...preview.selected[0],quantity:5}]}),code('invalid_procurement_draft_selection'));
});
test('foreign SKU, stale revision, missing and revoked ACL fail closed',async()=>{
  const f=fixture();f.verify();
  await assert.rejects(f.source.bind(actor,{...bind,skuId:id(20)}),code('catalog_part_mismatch'));
  await f.source.bind(actor,bind);f.revise();
  await assert.rejects(f.source.preview(actor,preview),code('inspection_not_current_confirmed'));
  f.revoke();await assert.rejects(f.report.read(actor,s),code('forbidden'));
  await assert.rejects(new FleetSheetDemandSource(f.db,f.stock).bind(actor,bind),code('forbidden'));
});
