import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';

test('manual reconciliation scan API is private, strict and safe to retry', {timeout:60000},async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001'),client=await t.login('+79996663981');
    const path='/api/admin/payment-ledger-scans';
    const id='00000000-0000-4000-9000-000000000081';
    const body={runId:id,fromDate:'2026-11-29',untilDate:'2026-11-30',batchSize:1};
    const start=(input:unknown,token?:string)=>t.api('POST',path,input,token);
    const read=(token:string)=>t.api('GET',path+'/'+id,undefined,token);
    const advance=(input:unknown,token:string)=>t.api('POST',path+'/'+id+'/advance',input,token);
    assert.equal((await start(body)).status,401);
    assert.equal((await start(body,client.token)).status,403);
    assert.equal((await start({...body,actorId:admin.id},admin.token)).status,400);
    assert.equal((await start({...body,batchSize:101},admin.token)).status,400);
    assert.equal((await start({...body,fromDate:'2026-02-30'},admin.token)).status,400);
    assert.equal((await t.api('POST',path+'?actorId='+client.id,body,admin.token)).status,400);
    assert.equal(ok(await start(body,admin.token)).created,true);
    assert.equal(ok(await start(body,admin.token)).created,false);
    assert.equal((await start({...body,batchSize:2},admin.token)).status,409);
    assert.equal((await read(client.token)).status,403);
    assert.equal((await advance({expectedPageVersion:0},client.token)).status,403);
    assert.equal((await advance({expectedPageVersion:'0'},admin.token)).status,400);
    assert.equal((await advance({expectedPageVersion:0,force:true},admin.token)).status,400);
    assert.equal(ok(await advance({expectedPageVersion:0},admin.token)).advanced,true);
    assert.equal(ok(await advance({expectedPageVersion:0},admin.token)).advanced,false);
    const result=ok(await read(admin.token));
    assert.equal(result.pageVersion,1);
    assert.equal(result.bankOutcomeConfirmed,false);
    assert.equal(result.coverage,'partial');
    assert.equal((await t.api('GET',path+'/'+id+'?limit=1',undefined,admin.token)).status,400);
    const response=await fetch(t.base+path+'/'+id,{headers:{authorization:'Bearer '+admin.token}});
    assert.equal(response.headers.get('cache-control'),'no-store');
    await t.db.query("update users set admin_preview_until=now()+interval '1 hour' where id=$1",[admin.id]);
    assert.equal((await read(admin.token)).status,403);
    assert.equal((await advance({expectedPageVersion:1},admin.token)).status,403);
  }finally{await t.close();}
});
