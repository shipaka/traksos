import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {forbidden,type AuthUser} from '../src/http/router.ts';
import {FleetOwnStockStore,type OwnStockAuthorization} from '../src/services/fleetOwnStockStore.ts';
const uuid=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor:AuthUser={id:uuid(1),phone:'',name:null,roles:['client'],status:'active',owner_id:null};
const scope={organizationId:uuid(2),skuId:uuid(3)};
const count={eventId:uuid(4),expectedVersion:0,action:{kind:'counted',quantity:0,reason:'Первичная сверка',countedOnHand:5,countedQuarantine:0,inventoryRef:uuid(5)}};
const reserve={eventId:uuid(6),expectedVersion:1,action:{kind:'reserved',quantity:4,reason:'Ремонт',reservationId:uuid(7),vehicleId:uuid(8),demandRef:uuid(9)}};
const code=(c:string)=>(e:unknown)=>typeof e==='object'&&e!==null&&'code' in e&&e.code===c;
function fixture(){
  let exists=false,allowed=true,writes=0,rows:any[]=[],linked=false;
  const q={
    async query(sql:string,p:unknown[]=[]){
      if(sql.startsWith('set transaction'))return [];
      if(sql.includes("payload->>'returnRef'"))return rows.filter(r=>r.payload.kind==='supplier_returned'&&r.payload.returnRef===p[0]).map(r=>({organization_id:scope.organizationId,sku_id:scope.skuId,event_id:r.event_id}));
      assert.equal(p[0],scope.organizationId);
      if(sql.includes('select sequence'))return p[1]===scope.skuId?rows:[];
      assert.equal(p[1],scope.skuId);
      if(sql.includes('insert into fleet_own_stock_streams')){exists=true;return [];}
      if(sql.includes('insert into fleet_own_stock_events')){
        writes++;rows.push({sequence:p[2],event_id:p[3],actor_id:p[4],at_ms:p[5],payload:JSON.parse(String(p[6]))});return [];
      }
      throw Error(sql);
    },
    async one(sql:string,p:unknown[]){
      if(sql.includes('from fleet_organizations')){assert.deepEqual(p,[scope.organizationId]);return {id:scope.organizationId};}
      if(sql.includes('fleet_procurement_receipt_links'))return linked?{stock_event_id:p[2]}:null;
      assert.match(sql,/for update/);assert.deepEqual(p,[scope.organizationId,scope.skuId]);return exists?{sku_id:scope.skuId}:null;
    },
  } as unknown as Queryable;
  const db={driver:'pg',tx:async<T>(fn:(q:Queryable)=>Promise<T>)=>{
    const old=[...rows],was=exists;try{return await fn(q);}catch(e){rows=old;exists=was;throw e;}
  }} as Db;
  const check=(tx:Queryable,a:AuthUser)=>{assert.equal(tx,q);assert.equal(a.id,actor.id);if(!allowed)throw forbidden();};
  const acl:OwnStockAuthorization={
    async read(tx,a,s){check(tx,a);assert.deepEqual(s,scope);},
    async write(tx,a,s){check(tx,a);assert.deepEqual(s,scope);},
    async snapshot(tx,a,org){check(tx,a);assert.equal(org,scope.organizationId);},
  };
  return {q,db,acl,link:()=>{linked=true;},store:new FleetOwnStockStore(db,acl,()=>100,{async reserve(){},async purchase(){}}),revoke:()=>{allowed=false;},writes:()=>writes};
}
test('first count and reservation are persisted; stale version and reused event ID fail',async()=>{
  const f=fixture();assert.equal((await f.store.read(actor,scope)).stock.available,null);
  await f.store.append(actor,scope,count);
  assert.equal((await f.store.append(actor,scope,reserve)).stock.available,1);
  assert.equal((await f.store.append(actor,scope,reserve)).replayed,true);
  await assert.rejects(f.store.append(actor,scope,{...reserve,expectedVersion:2}),code('stock_event_id_reused'));
  await assert.rejects(f.store.append(actor,scope,{...reserve,eventId:uuid(10)}),code('stock_version_changed'));
  assert.equal(f.writes(),2);
});
test('stock bounds checked before insert; client author and time rejected',async()=>{
  const f=fixture();await f.store.append(actor,scope,count);
  await assert.rejects(f.store.append(actor,scope,{...reserve,action:{...reserve.action,quantity:6}}),code('insufficient_stock'));
  await assert.rejects(f.store.append(actor,scope,{...reserve,actorId:uuid(10),atMs:1}),code('invalid_stock_command'));
  assert.equal(f.writes(),1);
});
test('snapshot omits uninitialized SKU instead of inventing zero; revoke blocks all operations',async()=>{
  const f=fixture();await f.store.append(actor,scope,count);
  const snapshot=await f.store.readOwnStock(f.q,actor,scope.organizationId,[scope.skuId,uuid(11)]);
  assert.deepEqual(snapshot.inventory,{kind:'available',observedAtMs:100,balances:[{skuId:scope.skuId,onHand:5,reserved:0,unit:'piece'}]});
  f.revoke();
  await assert.rejects(f.store.readOwnStock(f.q,actor,scope.organizationId,[scope.skuId]),code('forbidden'));
  await assert.rejects(f.store.append(actor,scope,count),code('forbidden'));
  await assert.rejects(new FleetOwnStockStore(f.db).read(actor,scope),code('forbidden'));
});

test('supplier return is default off; explicit guard confirms exact operation and replay',async()=>{
  const f=fixture();
  const receipt={eventId:uuid(20),expectedVersion:1,action:{kind:'received',receiptRef:uuid(21),quantity:3,reason:'Приход'}};
  const ret={eventId:uuid(22),expectedVersion:2,action:{kind:'supplier_returned',stockReceiptEventId:receipt.eventId,returnRef:uuid(23),quantity:2,reason:'Возврат поставщику'}};
  await f.store.append(actor,scope,count);await f.store.append(actor,scope,receipt);
  await assert.rejects(f.store.append(actor,scope,ret),code('forbidden'));
  let attempts:string[]=[];
  const guarded=new FleetOwnStockStore(f.db,f.acl,()=>100,undefined,{async reconcile(tx,a,s,input){
    assert.equal(tx,f.q);attempts.push(input.mode);
    return {...s,actorId:a.id,eventId:input.eventId,expectedVersion:input.expectedVersion,
      stockReceiptEventId:input.action.stockReceiptEventId,returnRef:input.action.returnRef,
      quantity:input.action.quantity,mode:input.mode,verified:true};
  }});
  assert.equal((await guarded.append(actor,scope,ret)).stock.available,6);
  assert.equal((await guarded.append(actor,scope,ret)).replayed,true);
  assert.deepEqual(attempts,['append','replay']);assert.equal(f.writes(),3);
  f.link();
  await assert.rejects(guarded.append(actor,scope,{...ret,eventId:uuid(24),expectedVersion:3,action:{...ret.action,returnRef:uuid(25),quantity:1}}),code('supplier_return_procurement_linked'));
  assert.equal(f.writes(),3);
});
