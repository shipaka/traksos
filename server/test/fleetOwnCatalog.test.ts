import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {forbidden,type AuthUser} from '../src/http/router.ts';
import {FleetOwnCatalog,type FleetCatalogAuthorization} from '../src/services/fleetOwnCatalog.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor:AuthUser={id:id(1),phone:'',name:null,roles:['client'],status:'active',owner_id:null};
const organizationId=id(2),skuId=id(3),referenceId=id(4),gtin='00012345600012';
const input={organizationId,skuId,referenceId,gtin};
const code=(c:string)=>(e:unknown)=>typeof e==='object'&&e!==null&&'code' in e&&e.code===c;
function fixture(){
  let allowed=true,verified=false,reviewed=true,row:any=null;
  const q={
    async query(sql:string,p:unknown[]=[]){
      if(sql.startsWith('set transaction'))return [];
      assert.equal(p[0],organizationId);
      return row?[row]:[];
    },
    async one(sql:string,p:unknown[]){
      if(sql.includes('from shop_catalog_entries'))return reviewed?{id:referenceId,brand:'Brand',article:'001-A',name:'Деталь',brand_key:'BRAND',article_key:'001-A'}:null;
      assert.equal(p[0],organizationId);
      if(sql.includes('insert into fleet_own_catalog')){
        row={organization_id:p[0],sku_id:p[1],reference_id:p[2],brand:p[3],article:p[4],name:p[5],gtin:p[9],reference_current:true};
        return row;
      }
      return row;
    },
  } as unknown as Queryable;
  const db={tx:async<T>(fn:(q:Queryable)=>Promise<T>)=>fn(q)} as Db;
  const acl:FleetCatalogAuthorization={
    async read(tx,a,org){assert.equal(tx,q);assert.equal(a.id,actor.id);assert.equal(org,organizationId);if(!allowed)throw forbidden();},
    async register(tx,a,c){assert.equal(tx,q);assert.equal(c.organizationId,organizationId);if(!allowed)throw forbidden();},
    async verifyGtin(){if(!verified)throw forbidden();},
  };
  return {db,service:new FleetOwnCatalog(db,acl),verify:()=>{verified=true;},revoke:()=>{allowed=false;},unreview:()=>{reviewed=false;}};
}
test('GTIN needs independent identity verification, and exact retry preserves SKU',async()=>{
  const f=fixture();await assert.rejects(f.service.register(actor,input),code('forbidden'));
  f.verify();
  const first=await f.service.register(actor,input);
  assert.equal(first.item.skuId,skuId);assert.equal(first.replayed,false);
  assert.equal((await f.service.register(actor,input)).replayed,true);
  await assert.rejects(f.service.register(actor,{...input,gtin:null}),code('fleet_sku_id_reused'));
});
test('unreviewed reference and raw scanner data are rejected; read requires live ACL',async()=>{
  const f=fixture();f.unreview();
  await assert.rejects(f.service.register(actor,{...input,gtin:null}),code('not_found'));
  await assert.rejects(f.service.list(actor,{organizationId,search:{kind:'gtin',gtin:']C10100012345600012'}}),code('invalid_fleet_catalog_search'));
  const r=await f.service.list(actor,{organizationId,search:{kind:'article',article:'001-a'}});
  assert.equal(r.compatibilityVerified,false);assert.equal(r.stockChanged,false);
  f.revoke();await assert.rejects(f.service.list(actor,{organizationId,search:{kind:'name',name:'Деталь'}}),code('forbidden'));
  await assert.rejects(new FleetOwnCatalog(f.db).list(actor,{organizationId,search:{kind:'name',name:'Деталь'}}),code('forbidden'));
});
