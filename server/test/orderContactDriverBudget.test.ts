import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {createOrderContactDriverBudget,type ContactBudgetCaps} from '../src/services/orderContactDriverBudget.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const order=id(1),owner=id(2),driver=id(3),actor={userId:owner,sessionHash:'a'.repeat(64)};
const limit={global:3,actor:2,session:2,actor_order:1};
const caps:ContactBudgetCaps={read:limit,change:limit,withdraw:limit};
function fixture(customCaps=caps){
  let rows=new Map<string,number>(),gate=true,active=true,clock='1000',moveClock=false,clockReads=0;
  let queries=0,proofs=0,dropFinal=false,failScope='',foreign=false;
  const db={driver:'pg',async tx<T>(fn:(q:Queryable)=>Promise<T>){
    const working=new Map(rows);
    const q={async query(sql:string,p:unknown[]){
      assert.match(sql,/pg_advisory_xact_lock/);assert.match(String(p[0]),/^order-contact:/);return [];
    },async one(sql:string,p:unknown[]=[]){
      queries++;
      if(sql.includes('join public.sessions')){
        proofs++;
        assert.match(sql,/for share of o,v,own,d,u,s/);
        assert.equal(p[1],actor.userId);
        if(!active||dropFinal&&proofs===2)return null;
        return {order_id:p[0],client_id:owner,driver_id:driver,actor_id:foreign?id(99):owner,viewer:'owner'};
      }
      if(sql.includes('floor(extract')){
        clockReads++;return {bucket:moveClock&&clockReads===2?'1001':clock};
      }
      assert.match(sql,/on conflict\(lane,scope,identity,bucket\) do update/);
      assert.match(String(p[2]),/^[0-9a-f]{64}$/);assert.notEqual(p[2],actor.sessionHash);
      if(p[1]===failScope)throw Error('database failure');
      const k=JSON.stringify(p.slice(0,4)),used=(working.get(k)??0)+1;
      if(used>Number(p[4]))return null;
      working.set(k,used);return {used};
    }} as unknown as Queryable;
    const result=await fn(q);rows=working;return result;
  }} as unknown as Db;
  const service=createOrderContactDriverBudget(db,{caps:customCaps,identityKey:Buffer.alloc(32,8),
    async verifiedDeployment(){return gate;}});
  return {db,service,rows:()=>rows,queries:()=>queries,
    disable:()=>{gate=false;},inactive:()=>{active=false;},dropFinal:()=>{dropFinal=true;},
    moveClock:()=>{moveClock=true;},next:()=>{clock='1001';},fail:(s:string)=>{failScope=s;},
    foreign:()=>{foreign=true;}};
}
test('admission checks participant and release gate without spending budget',async()=>{
  const f=fixture();assert.equal(await f.service.admit(actor,order,'read'),true);
  assert.equal(f.rows().size,0);f.disable();
  assert.equal(await f.service.admit(actor,order,'read'),false);
});
test('atomic four counters and cap rejection do not partially increment',async()=>{
  const f=fixture();assert.equal(await f.service.reserve(actor,order,'read'),true);
  assert.equal(f.rows().size,4);const saved=[...f.rows()];
  assert.equal(await f.service.reserve(actor,order,'read'),false);
  assert.deepEqual([...f.rows()],saved);
});
test('global/actor limits span orders and sessions',async()=>{
  const f=fixture();assert.equal(await f.service.reserve(actor,order,'change'),true);
  assert.equal(await f.service.reserve({...actor,sessionHash:'b'.repeat(64)},id(5),'change'),true);
  const before=[...f.rows()];
  assert.equal(await f.service.reserve({...actor,sessionHash:'c'.repeat(64)},id(6),'change'),false);
  assert.deepEqual([...f.rows()],before);
});
test('withdrawal capacity is isolated from exhausted change/read lanes',async()=>{
  const f=fixture();for(const lane of ['read','change'] as const){
    assert.equal(await f.service.reserve(actor,order,lane),true);
    assert.equal(await f.service.reserve(actor,order,lane),false);
  }
  assert.equal(await f.service.reserve(actor,order,'withdraw'),true);
});
test('new fixed window permits a fresh reservation',async()=>{
  const f=fixture();await f.service.reserve(actor,order,'read');f.next();
  assert.equal(await f.service.reserve(actor,order,'read'),true);assert.equal(f.rows().size,8);
});
test('clock boundary or lost participant after reservation rolls back all counters',async()=>{
  for(const mode of ['moveClock','dropFinal'] as const){
    const f=fixture();f[mode]();assert.equal(await f.service.reserve(actor,order,'read'),false);assert.equal(f.rows().size,0);
  }
});
test('database failure after partial writes, inactive or foreign actor fail closed',async()=>{
  const f=fixture();f.fail('session');assert.equal(await f.service.reserve(actor,order,'change'),false);
  assert.equal(f.rows().size,0);
  for(const mode of ['inactive','foreign','disable'] as const){
    const g=fixture();g[mode]();assert.equal(await g.service.reserve(actor,order,'change'),false);assert.equal(g.rows().size,0);
  }
});
test('invalid inputs never query; invalid config or mini database refuses construction',async()=>{
  const f=fixture();assert.equal(await f.service.reserve({...actor,sessionHash:'bad'},order,'read'),false);
  assert.equal(await f.service.reserve(actor,'bad','read'),false);assert.equal(f.queries(),0);
  assert.throws(()=>fixture({...caps,withdraw:{...limit,global:0}}));
  assert.throws(()=>createOrderContactDriverBudget({...f.db,driver:'mini'},{caps,identityKey:Buffer.alloc(32),
    async verifiedDeployment(){return true;}}));
});
