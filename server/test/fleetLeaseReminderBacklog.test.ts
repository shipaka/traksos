import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {createFleetLeaseReminderBacklog} from '../src/services/fleetLeaseReminderBacklog.ts';

const row={business_day:'2026-12-02',past_pending:'3',past_running:'11',future_jobs:'0'};
function fixture(){
  let allowed=true,fail=false,revokeDuring=false,revokeAfter=false;
  let rows:unknown[]=[{...row,recipient_id:'private',claim_token:'private'}];
  const queries:{sql:string;params?:unknown[]}[]=[];
  const db={driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>{
    const q={query:async(sql:string,params?:unknown[])=>{
      queries.push({sql,params});
      if(sql.startsWith('set '))return [];
      if(fail)throw Error('private database details');
      if(revokeDuring)allowed=false;
      return rows;
    }} as unknown as Queryable;
    const value=await fn(q);if(revokeAfter)allowed=false;return value;
  }} as unknown as Db;
  const policy={enabled:true,sampleLimit:10,allowObservation:()=>allowed};
  return {db,policy,queries,set:(v:unknown[])=>{rows=v;},
    deny:()=>{allowed=false;},fail:()=>{fail=true;},
    revokeDuring:()=>{revokeDuring=true;},revokeAfter:()=>{revokeAfter=true;}};
}
test('backlog observer is opt-in and bounded',()=>{
  const f=fixture();
  assert.equal(createFleetLeaseReminderBacklog(f.db),null);
  for(const sampleLimit of [0,10001,1.5,NaN])
    assert.throws(()=>createFleetLeaseReminderBacklog(f.db,{...f.policy,sampleLimit}));
  assert.equal(f.queries.length,0);
});
test('read-only capped observations distinguish exact zero from lower bound',async()=>{
  const f=fixture(),m=createFleetLeaseReminderBacklog(f.db,f.policy)!;
  assert.deepEqual(await m.read(),{businessDay:'2026-12-02',pastPending:{count:3,truncated:false},
    pastRunning:{count:10,truncated:true},futureJobs:{count:0,truncated:false}});
  assert.equal(f.queries[0].sql,'set transaction isolation level repeatable read read only');
  const q=f.queries[3];
  assert.deepEqual(q.params,[11]);
  assert.match(q.sql,/Europe\/Moscow/);
  assert.match(q.sql,/q.business_day<s.d and q.state='pending'/);
  assert.match(q.sql,/q.business_day<s.d and q.state='running'/);
  assert.match(q.sql,/q.business_day>s.d/);
  assert.equal(q.sql.match(/limit \$1::integer/g)?.length,3);
  assert.doesNotMatch(q.sql,/\b(insert|update|delete|recipient_id|organization_id|claim_token)\b/i);
});
test('exact limit is not marked truncated',async()=>{
  const f=fixture();f.set([{...row,past_running:'10',future_jobs:'11'}]);
  const v=await createFleetLeaseReminderBacklog(f.db,f.policy)!.read();
  assert.deepEqual(v?.pastRunning,{count:10,truncated:false});
  assert.deepEqual(v?.futureJobs,{count:10,truncated:true});
});
test('denial before/during/after transaction prevents disclosure',async()=>{
  for(const action of ['deny','revokeDuring','revokeAfter'] as const){
    const f=fixture();f[action]();
    assert.equal(await createFleetLeaseReminderBacklog(f.db,f.policy)!.read(),null);
    if(action==='deny')assert.equal(f.queries.length,0);
  }
});
test('invalid count, date, missing rows and SQL errors are not healthy zero',async()=>{
  for(const rows of [[],[row,row],[{...row,business_day:'2026-02-30'}],
    [{...row,past_pending:'-1'}],[{...row,past_running:'12'}],
    [{...row,future_jobs:0}],[{...row,past_pending:'03'}]]){
    const f=fixture();f.set(rows);
    assert.equal(await createFleetLeaseReminderBacklog(f.db,f.policy)!.read(),null);
  }
  const f=fixture();f.fail();
  assert.equal(await createFleetLeaseReminderBacklog(f.db,f.policy)!.read(),null);
});
test('overlapping reads denied locally; later read available',async()=>{
  const f=fixture(),m=createFleetLeaseReminderBacklog(f.db,f.policy)!;
  const first=m.read();assert.equal(await m.read(),null);
  assert.notEqual(await first,null);
  assert.notEqual(await m.read(),null);
});
