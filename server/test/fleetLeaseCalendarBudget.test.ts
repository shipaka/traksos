import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import type {Db,Queryable} from '../src/db/index.ts';
import {createFleetLeaseCalendarBudget as create,createFleetLeasePreferenceBudget as preferences} from '../src/services/fleetLeaseCalendarBudget.ts';

const actor='10000000-0000-4000-8000-000000000001';
const other='10000000-0000-4000-8000-000000000002';
const policy={key:Buffer.alloc(32,7),perActorPerMinute:2,globalPerMinute:3};
const op='lease-calendar-read' as const;
function fixture(){
  let bucket='29937600',broken=false,wrong=false;
  const counters=new Map<string,number>(),calls:unknown[][]=[];
  const db={driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>{
    const draft=new Map(counters);
    const q={one:async(sql:string)=>{assert.match(sql,/clock_timestamp/);return {bucket};},
      query:async(sql:string,p:unknown[]=[])=>{
        if(sql.startsWith('set local'))return [];
        assert.match(sql,/on conflict\(scope,identity_key,bucket\)/);
        calls.push(p);
        if(broken)throw Error('db unavailable');
        const k=JSON.stringify(p.slice(0,3)),used=(draft.get(k)??0)+1;
        if(used>Number(p[3]))return [];
        draft.set(k,used);
        return [{used:wrong?'invalid':used}];
      }} as unknown as Queryable;
    const result=await fn(q);
    counters.clear();for(const [k,v] of draft)counters.set(k,v);
    return result;
  }} as unknown as Db;
  return {db,counters,calls,next:()=>{bucket=String(Number(bucket)+1);},
    invalidBucket:()=>{bucket='bad';},fail:()=>{broken=true;},malformed:()=>{wrong=true;}};
}
test('global first, exact same DB minute, keyed actor pseudonym',async()=>{
  const m=fixture(),budget=create(m.db,policy);
  assert.equal(await budget.consume(actor,op),true);
  assert.deepEqual(m.calls,[['global','global','29937600',3],
    ['actor',createHmac('sha256',policy.key).update('fleet-lease-calendar-actor-v1:'+actor).digest('hex'),'29937600',2]]);
  assert.ok(!JSON.stringify(m.calls).includes(actor));
});
test('actor denial rolls back the global increment',async()=>{
  const m=fixture(),budget=create(m.db,policy);
  assert.equal(await budget.consume(actor,op),true);
  assert.equal(await budget.consume(actor,op),true);
  assert.equal(await budget.consume(actor,op),false);
  assert.equal(await budget.consume(other,op),true);
  assert.equal(await budget.consume(other,op),false);
  assert.equal(m.counters.get(JSON.stringify(['global','global','29937600'])),3);
});
test('separate adapter instances use the same persistent bucket',async()=>{
  const m=fixture();
  assert.equal(await create(m.db,policy).consume(actor,op),true);
  assert.equal(await create(m.db,policy).consume(actor,op),true);
  assert.equal(await create(m.db,policy).consume(actor,op),false);
  m.next();
  assert.equal(await create(m.db,policy).consume(actor,op),true);
});
test('invalid actor or operation does not touch counters',async()=>{
  const m=fixture(),budget=create(m.db,policy);
  assert.equal(await budget.consume('invalid',op),false);
  assert.equal(await budget.consume(actor,'other' as typeof op),false);
  assert.equal(m.calls.length,0);
});
test('missing or unsafe configuration is not silently defaulted',()=>{
  const m=fixture();
  for(const p of [{...policy,key:Buffer.alloc(8)},{...policy,perActorPerMinute:0},
    {...policy,globalPerMinute:1},{...policy,globalPerMinute:10001},{...policy,perActorPerMinute:1.5}]){
    assert.throws(()=>create(m.db,p),/policy unavailable/);
  }
  assert.throws(()=>create({...m.db,driver:'mini'},policy),/policy unavailable/);
});
test('database failure, invalid DB clock or malformed result deny and do not commit',async()=>{
  for(const change of ['fail','invalidBucket','malformed'] as const){
    const m=fixture();m[change]();
    assert.equal(await create(m.db,policy).consume(actor,op),false);
    assert.equal(m.counters.size,0);
  }
});
test('adapter copies configuration instead of reading mutable caller values',async()=>{
  const m=fixture(),p={...policy,key:Buffer.from(policy.key)},budget=create(m.db,p);
  p.key.fill(0);p.perActorPerMinute=100;
  assert.equal(await budget.consume(actor,op),true);
  assert.equal(await budget.consume(actor,op),true);
  assert.equal(await budget.consume(actor,op),false);
  assert.equal(m.calls[1]![1],createHmac('sha256',policy.key).update('fleet-lease-calendar-actor-v1:'+actor).digest('hex'));
});

const prefPolicy={...policy,preferenceReadPerActorPerMinute:1,preferenceWritePerActorPerMinute:1};
const read='lease-preference-read' as const,write='lease-preference-write' as const;
test('calendar and preferences share persistent global and actor ceilings',async()=>{
  const m=fixture(),calendar=create(m.db,policy),prefs=preferences(m.db,prefPolicy);
  assert.equal(await calendar.consume(actor,op),true);
  assert.equal(await prefs.consume(actor,read),true);
  assert.equal(await prefs.consume(actor,write),false);
  assert.equal(await prefs.consume(other,write),true);
  assert.equal(await calendar.consume(other,op),false);
  assert.equal(m.counters.get(JSON.stringify(['global','global','29937600'])),3);
});
test('read and write sublimits are distinct; denial rolls back aggregate counters',async()=>{
  const m=fixture(),prefs=preferences(m.db,prefPolicy);
  assert.equal(await prefs.consume(actor,read),true);
  const snapshot=[...m.counters];
  assert.equal(await prefs.consume(actor,read),false);
  assert.deepEqual([...m.counters],snapshot);
  assert.equal(await prefs.consume(actor,write),true);
  const key=(operation:string)=>createHmac('sha256',policy.key)
    .update('fleet-lease-preference-op-v1:'+operation+':'+actor).digest('hex');
  assert.equal(m.counters.get(JSON.stringify(['actor',key(read),'29937600'])),1);
  assert.equal(m.counters.get(JSON.stringify(['actor',key(write),'29937600'])),1);
  assert.ok(!JSON.stringify(m.calls).includes(actor));
});
test('preference quotas persist across adapter instances and reset at next database minute',async()=>{
  const m=fixture();
  assert.equal(await preferences(m.db,prefPolicy).consume(actor,read),true);
  assert.equal(await preferences(m.db,prefPolicy).consume(actor,read),false);
  m.next();
  assert.equal(await preferences(m.db,prefPolicy).consume(actor,read),true);
});
test('preference budget rejects invalid operation and policy before reservations',async()=>{
  const m=fixture(),prefs=preferences(m.db,prefPolicy);
  assert.equal(await prefs.consume(actor,'other' as typeof read),false);
  assert.equal(await prefs.consume('invalid',write),false);
  for(const p of [{...prefPolicy,preferenceReadPerActorPerMinute:0},
    {...prefPolicy,preferenceWritePerActorPerMinute:3},
    {...prefPolicy,preferenceReadPerActorPerMinute:1.5}]){
    assert.throws(()=>preferences(m.db,p),/policy unavailable/);
  }
  assert.equal(m.calls.length,0);
});
test('preference admission snapshots configuration and denies DB failure',async()=>{
  const m=fixture(),p={...prefPolicy,key:Buffer.from(policy.key)},prefs=preferences(m.db,p);
  p.key.fill(0);p.preferenceReadPerActorPerMinute=2;
  assert.equal(await prefs.consume(actor,read),true);
  assert.equal(await prefs.consume(actor,read),false);
  m.fail();
  assert.equal(await prefs.consume(other,write),false);
  assert.equal(m.counters.get(JSON.stringify(['global','global','29937600'])),1);
});
