import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';

test('saved scan registry is private, filtered and stable across progress updates', {timeout:60000},async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001'),client=await t.login('+79996663991');
    const path='/api/admin/payment-ledger-scans';
    const ids=[1,2,3].map(n=>'00000000-0000-4000-9000-00000000009'+n);
    for(const runId of ids){
      ok(await t.api('POST',path,{runId,fromDate:'2026-11-29',untilDate:'2026-11-30',batchSize:1},admin.token));
    }
    // Equal timestamps exercise deterministic UUID tie-breaking.
    await t.db.query("update payment_ledger_scan_runs set created_at='2026-11-29T12:00:00Z' where id=any($1::uuid[])",[ids]);
    const read=(query:string,token=admin.token)=>t.api('GET',path+query,undefined,token);
    assert.equal((await t.api('GET',path)).status,401);
    assert.equal((await read('',client.token)).status,403);
    const first=ok(await read('?limit=1'));
    assert.deepEqual(first.items.map((r:any)=>r.id),[ids[2]]);
    assert.equal(first.hasMore,true);assert.equal(first.nextRunId,ids[2]);
    assert.equal(first.bankOutcomeConfirmed,false);
    assert.equal('afterPaymentId' in first.items[0],false);
    ok(await t.api('POST',path+'/'+ids[0]+'/advance',{expectedPageVersion:0},admin.token));
    const second=ok(await read('?limit=1&beforeRunId='+first.nextRunId));
    assert.deepEqual(second.items.map((r:any)=>r.id),[ids[1]]);
    const third=ok(await read('?limit=1&beforeRunId='+second.nextRunId));
    assert.deepEqual(third.items.map((r:any)=>r.id),[ids[0]]);
    assert.equal(third.hasMore,false);assert.equal(third.nextRunId,null);
    assert.equal(third.items[0].state,'exhausted');
    assert.equal(third.items[0].unknownCount,'0');
    assert.deepEqual(ok(await read('?state=pending')).items.map((r:any)=>r.id),[ids[2],ids[1]]);
    assert.deepEqual(ok(await read('?state=exhausted')).items.map((r:any)=>r.id),[ids[0]]);
    assert.deepEqual(ok(await read('?state=running')).items,[]);
    for(const query of ['?state=paid','?limit=101','?limit=0','?state=all&state=pending','?actorId='+client.id,'?beforeRunId=bad','?beforeRunId=00000000-0000-4000-9000-000000000099']){
      assert.equal((await read(query)).status,400,query);
    }
    await t.db.query("update users set admin_preview_until=now()+interval '1 hour' where id=$1",[admin.id]);
    assert.equal((await read('')).status,403);
  }finally{await t.close();}
});
