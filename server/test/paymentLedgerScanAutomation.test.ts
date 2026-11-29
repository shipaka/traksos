import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
import type {AuthUser} from '../src/http/router.ts';
import {setLedgerScanAutomation,processOneAuthorizedLedgerScanPage} from '../src/services/paymentLedgerScanAutomation.ts';

test('automatic scan advances only explicitly authorized runs and audits system work', {timeout:60000},async()=>{
  const t=await setup();
  try{
    const login=await t.login('+79990000001'),clientLogin=await t.login('+79996664001');
    const actor=async(id:string)=>{
      const a=await t.db.one<AuthUser>('select id,phone,name,roles,status,owner_id from users where id=$1',[id]);
      assert.ok(a);return a;
    };
    const admin=await actor(login.id),client=await actor(clientLogin.id);
    const path='/api/admin/payment-ledger-scans';
    const ids=[1,2,3].map(n=>'00000000-0000-4000-9000-00000000010'+n);
    for(const runId of ids)ok(await t.api('POST',path,{runId,fromDate:'2026-11-29',untilDate:'2026-11-30',batchSize:1},login.token));
    assert.equal((await processOneAuthorizedLedgerScanPage(t.db)).advanced,false);
    await assert.rejects(()=>setLedgerScanAutomation(t.db,client,ids[0]!,true),{status:403});
    assert.equal((await setLedgerScanAutomation(t.db,admin,ids[0]!,true)).changed,true);
    assert.equal((await setLedgerScanAutomation(t.db,admin,ids[0]!,true)).changed,false);
    const results=await Promise.all([processOneAuthorizedLedgerScanPage(t.db),processOneAuthorizedLedgerScanPage(t.db)]);
    assert.equal(results.filter(r=>r.advanced).length,1);
    const run=ok(await t.api('GET',path+'/'+ids[0],undefined,login.token));
    assert.equal(run.pageVersion,1);assert.equal(run.state,'exhausted');assert.equal(run.bankOutcomeConfirmed,false);
    const audit=await t.db.query<{actor_id:string|null;data:any}>(`select actor_id,data from audit_log
      where action='ledger_scan.automatic_page_committed' and target=$1`,[ids[0]]);
    assert.equal(audit.length,1);assert.equal(audit[0]!.actor_id,null);assert.equal(audit[0]!.data.approvedBy,admin.id);
    assert.equal((await setLedgerScanAutomation(t.db,admin,ids[1]!,true)).changed,true);
    assert.equal((await setLedgerScanAutomation(t.db,admin,ids[1]!,false)).changed,true);
    await setLedgerScanAutomation(t.db,admin,ids[2]!,true);
    await t.db.query("update users set admin_preview_until=now()+interval '1 hour' where id=$1",[admin.id]);
    assert.equal((await processOneAuthorizedLedgerScanPage(t.db)).advanced,false);
    await assert.rejects(()=>setLedgerScanAutomation(t.db,admin,ids[1]!,true),{status:403});
    const pending=await t.db.query<{page_version:number}>('select page_version from payment_ledger_scan_runs where id=any($1::uuid[])',[ids.slice(1)]);
    assert.deepEqual(pending.map(r=>r.page_version),[0,0]);
  }finally{await t.close();}
});
