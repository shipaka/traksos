import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Queryable} from '../src/db/index.ts';
import {createOrderContactEpochAuthority} from '../src/services/orderContactEpoch.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const scope={orderId:id(1),clientId:id(2),vehicleId:id(3),driverId:id(4)};
function fixture(){
  const row={order_id:scope.orderId,client_id:scope.clientId,vehicle_id:scope.vehicleId,
    driver_id:scope.driverId,order_generation:'1',vehicle_generation:'2',owner_generation:'3',driver_generation:'4'};
  let gates=0,queries=0,denyAt=0,missing=false,throws=false;
  const q={async one(sql:string,args:unknown[]){
    queries++;
    assert.match(sql,/for share of o,v,own,d/);
    assert.deepEqual(args,[scope.orderId,scope.clientId,scope.vehicleId,scope.driverId]);
    if(throws)throw Error('database unavailable');
    return missing?null:row;
  }} as unknown as Queryable;
  const authority=createOrderContactEpochAuthority({async verifiedDeployment(actual){
    assert.equal(actual,q); return ++gates!==denyAt;
  }});
  return {row,q,authority,queries:()=>queries,denyAt:(n:number)=>{denyAt=n;},
    missing:()=>{missing=true;},fail:()=>{throws=true;}};
}
test('exact four persisted generations and same canonical scope',async()=>{
  const f=fixture();
  assert.deepEqual(await f.authority.current(f.q,scope),{...scope,scopeEpoch:'contact-v1:1.2.3.4'});
});
test('driver or ownership ABA must receive a different durable version',async()=>{
  const f=fixture();const first=await f.authority.current(f.q,scope);
  f.row.vehicle_generation='15';f.row.driver_generation='16';
  const after=await f.authority.current(f.q,scope);
  assert.notEqual(after?.scopeEpoch,first?.scopeEpoch);
});
test('invalid generations never round or fall back',async()=>{
  for(const value of ['0','01','-1','1e3','9223372036854775808','999999999999999999999','']){
    const f=fixture();f.row.driver_generation=value;
    assert.equal(await f.authority.current(f.q,scope),null);
  }
  const f=fixture();f.row.driver_generation='9223372036854775807';
  assert.match((await f.authority.current(f.q,scope))!.scopeEpoch,/9223372036854775807$/);
});
test('scope mismatch or no current relationship fails closed',async()=>{
  const f=fixture();f.row.client_id=id(99);
  assert.equal(await f.authority.current(f.q,scope),null);
  const g=fixture();g.missing();
  assert.equal(await g.authority.current(g.q,scope),null);
});
test('no driver, self driver or invalid order never queries',async()=>{
  const f=fixture();
  for(const input of [{...scope,driverId:null},{...scope,driverId:scope.clientId},{...scope,orderId:'invalid'}])
    assert.equal(await f.authority.current(f.q,input),null);
  assert.equal(f.queries(),0);
});
test('deployment gate must pass both sides of locked read',async()=>{
  for(const n of [1,2]){
    const f=fixture();f.denyAt(n);
    assert.equal(await f.authority.current(f.q,scope),null);
    assert.equal(f.queries(),n-1);
  }
});
test('query failure is not an authorization',async()=>{
  const f=fixture();f.fail();
  assert.equal(await f.authority.current(f.q,scope),null);
});
