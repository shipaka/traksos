import assert from 'node:assert/strict';
import { test } from 'node:test';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { setup } from './helpers.ts';
import { TechnicalHttpMetrics } from '../src/services/technicalHttpMetrics.ts';

test('combined HTTP app isolates diagnostic, technical and financial read models', {timeout:60000}, async()=>{
  const t=await setup();
  const { createApp }=await import('../src/app.ts');
  let monotonic=0;
  const metrics=new TechnicalHttpMetrics({bucketMs:1000,windowBuckets:2,minResponses:1,
    durationBoundsMs:[10,50,100,1000]},()=>monotonic);
  const app=createApp({db:t.db,sms:t.sms,push:t.push,payments:t.payments,now:t.clock.now,
    technicalHttpMetrics:metrics,technicalOverview:{maxAlertAgeMs:1000,alertLimit:10,activeProviderOperations:[]}});
  // Only this disposable app gets a synthetic failing route.
  app.router.get('/api/test-shared-modules/:id',false,()=>{throw new Error('injected test fault');});
  const server=http.createServer((req,res)=>void app.handle(req,res));
  try{
    const admin=await t.login('+79990000001');
    const a=await t.login('+79996663741','master');
    const b=await t.login('+79996663742','master');
    const client=await t.login('+79996663743','client');
    await t.db.query(`insert into ledger_entries(account,performer_id,kind,amount,created_at)
      values ('performer',$1,'earning',111,'2026-11-29T12:00:00Z'),
             ('performer',$2,'earning',222,'2026-11-29T12:00:00Z')`,[a.id,b.id]);
    const before=await t.db.query('select performer_id,kind,amount from ledger_entries order by id');
    await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
    const base='http://127.0.0.1:'+(server.address() as AddressInfo).port;
    let requests=0;
    async function get(path:string,token?:string){
      requests++;
      const response=await fetch(base+path,{headers:token?{authorization:'Bearer '+token}:{}});
      return {status:response.status,body:await response.json(),cache:response.headers.get('cache-control')};
    }
    monotonic=1000;
    const fault=await get('/api/test-shared-modules/private-marker?secret=private-query');
    assert.equal(fault.status,500);
    const diagnostics='/api/admin/diagnostics?requestId='+fault.body.requestId;
    const journal=await get(diagnostics,admin.token);
    assert.equal(journal.status,200);
    assert.equal(journal.body.rows.length,1);
    assert.equal(journal.body.rows[0].path,'/api/test-shared-modules/:id');
    assert.equal(journal.body.rows[0].category,'http_server_error');
    assert.doesNotMatch(JSON.stringify(journal.body),/private-marker|private-query/);
    const overview='/api/admin/technical-overview';
    const bank='/api/admin/payment-ledger-exceptions';
    const performer='/api/performer/ledger/period?fromDate=2026-11-29&untilDate=2026-11-30';
    assert.equal((await get(overview,admin.token)).status,200);
    const reconciled=await get(bank,admin.token);
    assert.equal(reconciled.status,200);
    assert.equal(reconciled.body.bankOutcomeConfirmed,false);
    assert.equal(reconciled.cache,'no-store');
    for(const [actor,amount] of [[a,'111'],[b,'222']] as const){
      const report=await get(performer,actor.token);
      assert.equal(report.status,200);
      assert.equal(report.body.movements.earnings,amount);
      assert.equal(report.body.bankReceiptConfirmed,false);
      assert.equal(report.cache,'no-store');
    }
    for(const path of [diagnostics,overview,bank,performer]){
      assert.equal((await get(path,client.token)).status,403,path);
    }
    assert.equal((await get('/api/health')).status,200);
    assert.deepEqual(await t.db.query('select performer_id,kind,amount from ledger_entries order by id'),before);
    monotonic=3000;
    const summary=metrics.snapshot();
    assert.equal(summary.completeWindow,true);
    assert.equal(summary.completed,requests);
    assert.equal(summary.serverErrors,1);
    assert.equal(summary.abandoned,0);
    assert.equal(summary.errorRate,1/requests);
    assert.doesNotMatch(JSON.stringify(summary),/private-marker|private-query/);
  }finally{
    if(server.listening)await new Promise<void>(resolve=>server.close(()=>resolve()));
    await t.close();
  }
});
