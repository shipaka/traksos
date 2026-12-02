import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {readFleetLeaseReminderQueueHealth} from '../src/services/fleetLeaseReminderQueueHealth.ts';

const row={business_day:'2026-12-02',total:'10',pending:'4',running:'2',done:'3',exhausted:'1',ready:'2',expired:'1'};
function fixture(){
  let allowed=true,denyDuringRead=false,denyAfterTx=false,fail=false,queries=0;
  let rows:unknown[]=[{...row,recipient_id:'must-not-leak',claim_token:'must-not-leak'}];
  const db={driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>{
    const q={query:async(sql:string)=>{
      ++queries;
      if(sql.startsWith('set '))return [];
      assert.match(sql,/clock_timestamp\(\)/);
      assert.match(sql,/Europe\/Moscow/);
      assert.match(sql,/count\(\*\)/);
      assert.doesNotMatch(sql,/recipient_id|organization_id|claim_token|for update/i);
      if(fail)throw Error('private database details');
      if(denyDuringRead)allowed=false;
      return rows;
    }} as unknown as Queryable;
    const result=await fn(q);if(denyAfterTx)allowed=false;return result;
  }} as unknown as Db;
  return {read:()=>readFleetLeaseReminderQueueHealth(db,()=>allowed),queries:()=>queries,
    deny:()=>{allowed=false;},revokeOnRead:()=>{denyDuringRead=true;},revokeAfterTx:()=>{denyAfterTx=true;},
    fail:()=>{fail=true;},set:(r:unknown[])=>{rows=r;}};
}
test('authorized health returns only validated daily aggregate counts',async()=>{
  const m=fixture();assert.deepEqual(await m.read(),{businessDay:'2026-12-02',total:10,pending:4,
    running:2,done:3,exhausted:1,ready:2,expired:1});
  assert.equal(m.queries(),4);
});
test('authorization denied before, during or after query returns no counts',async()=>{
  for(const action of ['deny','revokeOnRead','revokeAfterTx'] as const){
    const m=fixture();m[action]();assert.equal(await m.read(),null);
    if(action==='deny')assert.equal(m.queries(),0);
  }
});
test('invalid count, invalid business date or inconsistent totals fail closed',async()=>{
  for(const change of [{total:'9'},{ready:'5'},{expired:'3'},{pending:'-1'},{total:'9007199254740992'},
    {business_day:'2026-02-30'},{running:2},{done:'03'}]){
    const m=fixture();m.set([{...row,...change}]);assert.equal(await m.read(),null);
  }
});
test('empty authorized queue is distinct from failed or missing result',async()=>{
  const m=fixture();m.set([{business_day:'2026-12-02',total:'0',pending:'0',running:'0',done:'0',exhausted:'0',ready:'0',expired:'0'}]);
  assert.equal((await m.read())?.total,0);
  m.set([]);assert.equal(await m.read(),null);
  m.set([row,row]);assert.equal(await m.read(),null);
  m.fail();assert.equal(await m.read(),null);
});
