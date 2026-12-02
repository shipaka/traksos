import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {createFleetLeaseReminderRetention} from '../src/services/fleetLeaseReminderRetention.ts';

function fixture(){
  let permitted=true,revokeAfterFirst=false,revokeAfterSecond=false,failSecond=false;
  let committed=0,rolledBack=0;
  let rows:unknown=[{removed:'3'}];
  const queries:{sql:string;params:unknown}[]=[];
  const db={driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>{
    const q={query:async(sql:string,params?:unknown)=>{
      queries.push({sql,params});
      if(sql.startsWith('set '))return [];
      if(sql.includes('delete from fleet_lease_reminder_queue')){
        if(revokeAfterFirst)permitted=false;
        return rows;
      }
      if(failSecond)throw Error('private database details');
      if(revokeAfterSecond)permitted=false;
      return [{removed:'2'}];
    }} as unknown as Queryable;
    try{const r=await fn(q);++committed;return r;}catch(e){++rolledBack;throw e;}
  }} as unknown as Db;
  const policy={enabled:true,terminalDays:30,budgetMinutes:1440,batchSize:10,
    allowMaintenance:()=>permitted};
  return {db,policy,queries,counts:()=>({committed,rolledBack}),
    deny:()=>{permitted=false;},revokeFirst:()=>{revokeAfterFirst=true;},
    revokeSecond:()=>{revokeAfterSecond=true;},fail:()=>{failSecond=true;},
    set:(value:unknown)=>{rows=value;}};
}
test('retention is opt-in and rejects unsafe bounds',()=>{
  const f=fixture();
  assert.equal(createFleetLeaseReminderRetention(f.db),null);
  for(const change of [{terminalDays:0},{budgetMinutes:60},{batchSize:1001},{batchSize:1.2}]){
    assert.throws(()=>createFleetLeaseReminderRetention(f.db,{...f.policy,...change}));
  }
  assert.equal(f.queries.length,0);
});
test('bounded terminal and budget deletes use database time and skip locked rows',async()=>{
  const f=fixture(),m=createFleetLeaseReminderRetention(f.db,f.policy)!;
  assert.deepEqual(await m.run(),{status:'complete',terminalRemoved:3,budgetRemoved:2});
  const [a,b]=f.queries.slice(2);
  assert.match(a.sql,/state in \('done','exhausted'\)/);
  assert.match(a.sql,/claim_token is null and lease_until is null/);
  assert.match(a.sql,/Europe\/Moscow/);
  assert.deepEqual(a.params,[30,10]);assert.deepEqual(b.params,[1440,10]);
  for(const q of [a,b]){
    assert.match(q.sql,/transaction_timestamp\(\)/);
    assert.match(q.sql,/limit \$2::integer for update skip locked/);
    assert.doesNotMatch(q.sql,/delete from (?:fleet_lease_reminder_receipt|notifications|fleet_lease_contract)/);
  }
  assert.deepEqual(f.counts(),{committed:1,rolledBack:0});
});
test('denied gate issues no SQL',async()=>{
  const f=fixture();f.deny();
  assert.deepEqual(await createFleetLeaseReminderRetention(f.db,f.policy)!.run(),{status:'disabled'});
  assert.equal(f.queries.length,0);
});
test('revocation after either statement rolls back both operations',async()=>{
  for(const action of ['revokeFirst','revokeSecond'] as const){
    const f=fixture();f[action]();
    assert.deepEqual(await createFleetLeaseReminderRetention(f.db,f.policy)!.run(),{status:'unavailable'});
    assert.deepEqual(f.counts(),{committed:0,rolledBack:1});
  }
});
test('invalid count or second SQL failure never reports a successful cleanup',async()=>{
  for(const v of [[],[{removed:'11'}],[{removed:'-1'}],[{removed:3}],[{removed:'01'}]]){
    const f=fixture();f.set(v);
    assert.deepEqual(await createFleetLeaseReminderRetention(f.db,f.policy)!.run(),{status:'unavailable'});
    assert.equal(f.counts().rolledBack,1);
  }
  const f=fixture();f.fail();
  assert.deepEqual(await createFleetLeaseReminderRetention(f.db,f.policy)!.run(),{status:'unavailable'});
  assert.equal(f.counts().rolledBack,1);
});
test('same process cannot run overlapping maintenance transactions',async()=>{
  const f=fixture(),m=createFleetLeaseReminderRetention(f.db,f.policy)!;
  const first=m.run();
  assert.deepEqual(await m.run(),{status:'unavailable'});
  assert.equal((await first).status,'complete');
  assert.equal(f.counts().committed,1);
});
