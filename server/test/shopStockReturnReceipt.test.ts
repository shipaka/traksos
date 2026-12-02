import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import type {AuthUser} from '../src/http/router.ts';
import {receivingDigest,type ShopReceivingStore} from '../src/services/shopReceivingStore.ts';
import {ShopStockReturnReceipt,type HistoricalReturnAuthority} from '../src/services/shopStockReturnReceipt.ts';
const id=(n:number)=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor:AuthUser={id:id(1),phone:'fixture',name:null,roles:['client'],status:'active',owner_id:null};
const scope={organizationId:id(2),skuId:id(3)};
const stock={eventId:id(4),expectedVersion:2,action:{kind:'supplier_returned',stockReceiptEventId:id(5),
  returnRef:id(6),quantity:1,reason:'Возврат'}};
const receiving={orderId:id(7),requestId:id(8),expectedVersion:1,legalScope:'legal-1',authorityRevision:'acl-1',
  observation:{kind:'return',receiptLineId:id(9),quantity:1,observedAt:'2026-12-01T10:00:00Z',evidenceRefs:[id(10)]}};
const input={scope,stock,receiving};
const observed={orderId:receiving.orderId,clientId:actor.id,actorId:actor.id,legalScope:'legal-1',
  authorityRevision:'acl-1',receiptLineId:id(9),sourceEventId:id(11),sourceEventHash:'a'.repeat(64),
  sourceAttestationId:id(12),returnEventId:receiving.requestId,returnEventHash:'b'.repeat(64),
  returnAttestationId:id(13),receivingVersion:1,observedQuantity:2,requestedQuantity:1,
  priorSupplierReturns:0,requestHash:receivingDigest(receiving),snapshotHash:'c'.repeat(64)};
const original={sequence:2,event_id:id(5),actor_id:actor.id,at_ms:'100',
  payload:{kind:'received',receiptRef:id(14),quantity:2,reason:'Приход'}};
const returned={sequence:3,event_id:id(4),actor_id:actor.id,at_ms:'200',payload:stock.action};
const requestDigest=receivingDigest(input);
const pairDigest=receivingDigest({format:'shop-stock-return-pair-v1',requestDigest,observed,stock:{original,returned}});
type Mode='ok'|'no-receiving'|'no-stock'|'bad-stock'|'duplicate'|'no-proof'|'bad-proof'|'revoked'|'changed-receiving'|'changed-stock'|'changed-commitment'|'no-seal'|'bad-seal'|'changed-seal';
function fixture(mode:Mode='ok',enabled=true){
  let reads=0,authorizations=0,proofs=0,stockReads=0,seals=0;const trace:string[]=[];
  const q={one:async(sql:string)=>{if(sql.includes('stock_return_pair_state')){seals++;return {stock_return_pair_state:mode==='no-seal'?'pending':'sealed',
        stock_return_pair_digest:mode==='bad-seal'||(mode==='changed-seal'&&seals===2)?'d'.repeat(64):pairDigest};}
      assert.match(sql,/fleet_organizations/);trace.push('org');return {id:scope.organizationId};},
    query:async(sql:string)=>{
      assert.doesNotMatch(sql,/\b(insert|update\s+fleet|delete)\b/i);
      if(sql.startsWith('set transaction'))return [];
      if(sql.includes('event_id in')){
        stockReads++;trace.push('stock');
        if(mode==='no-stock')return [original];
        if(mode==='bad-stock')return [original,{...returned,payload:{...stock.action,reason:'other'}}];
        if(mode==='changed-stock'&&stockReads===2)return [original,{...returned,at_ms:'201'}];
        return [original,returned];
      }
      if(sql.includes("payload->>'returnRef'")){
        const ref={organization_id:scope.organizationId,sku_id:scope.skuId,event_id:stock.eventId};
        return mode==='duplicate'?[ref,ref]:[ref];
      }
      throw Error('unexpected SQL');
    }} as unknown as Queryable;
  const db={driver:'pg',tx:async<T>(fn:(q:Queryable)=>Promise<T>)=>fn(q)} as Db;
  const store={inspectStockedReturn:async(tx:Queryable)=>{
    assert.equal(tx,q);reads++;trace.push('receive');
    return mode==='no-receiving'?null:mode==='changed-receiving'&&reads===2?{...observed,returnAttestationId:id(99)}:observed;
  }} as unknown as Pick<ShopReceivingStore,'inspectStockedReturn'>;
  const grant={actorId:actor.id,requestDigest,generation:'g1',permitted:true};
  const authority:HistoricalReturnAuthority={
    authorize:async(tx)=>{assert.equal(tx,q);authorizations++;trace.push('auth');
      return mode==='revoked'&&authorizations===2?null:grant;},
    confirm:async(tx,_actor,_input,_observed,_grant,digest)=>{
      assert.equal(tx,q);proofs++;trace.push('proof');
      if(mode==='no-proof')return null;
      assert.equal(digest,pairDigest);
      return {...grant,pairDigest:mode==='bad-proof'?'d'.repeat(64):pairDigest,
        commitmentId:mode==='changed-commitment'&&proofs===2?id(99):id(15)};
    }};
  return {service:new ShopStockReturnReceipt(db,store,authority,enabled),trace};
}
test('exact independent historical pair and current scope return minimal receipt only',async()=>{
  const f=fixture();assert.deepEqual(await f.service.inspect(actor,'Bearer token',input),
    {status:'confirmed',orderId:receiving.orderId,receivingEventId:receiving.requestId,
      receivingVersion:2,stockEventId:stock.eventId,stockVersion:3});
  assert.deepEqual(f.trace,['org','receive','auth','stock','proof','receive','auth','stock','proof']);
});
test('absent receiving or stock and mismatched or duplicate stock rows remain unresolved',async()=>{
  for(const mode of ['no-receiving','no-stock','bad-stock','duplicate'] as const){
    const f=fixture(mode);assert.deepEqual(await f.service.inspect(actor,'Bearer token',input),{status:'unresolved'});
    assert.equal(f.trace.includes('proof'),false);
  }
});
test('matching rows without independently committed proof never confirm',async()=>{
  for(const mode of ['no-proof','bad-proof'] as const){
    const f=fixture(mode);assert.deepEqual(await f.service.inspect(actor,'Bearer token',input),{status:'unresolved'});
  }
});
test('revoked or changed evidence, stock or proof during disclosure fail closed',async()=>{
  for(const mode of ['revoked','changed-receiving','changed-stock','changed-commitment'] as const){
    const f=fixture(mode);assert.deepEqual(await f.service.inspect(actor,'Bearer token',input),{status:'unresolved'});
  }
});
test('default-off and inconsistent original quantities are denied before transaction',async()=>{
  const f=fixture('ok',false);await assert.rejects(f.service.inspect(actor,'Bearer token',input));assert.deepEqual(f.trace,[]);
  const g=fixture();await assert.rejects(g.service.inspect(actor,'Bearer token',{...input,stock:{...stock,action:{...stock.action,quantity:2}}}));
  assert.deepEqual(g.trace,[]);
});

test('no seal, wrong seal or changed seal prevents historical confirmation',async()=>{
  for(const mode of ['no-seal','bad-seal','changed-seal'] as const){
    const f=fixture(mode);assert.deepEqual(await f.service.inspect(actor,'Bearer token',input),{status:'unresolved'});
  }
});
