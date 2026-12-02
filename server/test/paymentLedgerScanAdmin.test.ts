import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './helpers.ts';
import type {AuthUser} from '../src/http/router.ts';
import {startAdminLedgerScan,advanceAdminLedgerScan,readAdminLedgerScan} from '../src/services/paymentLedgerScanAdmin.ts';

test('manual scan requires live permanent admin and audits only committed progress', {timeout:60000},async()=>{
  const t=await setup();
  try{
    const adminLogin=await t.login('+79990000001');
    const customerLogin=await t.login('+79996663971');
    const actor=async(id:string)=>{
      const a=await t.db.one<AuthUser>('select id,phone,name,roles,status,owner_id from users where id=$1',[id]);
      assert.ok(a);return a;
    };
    const admin=await actor(adminLogin.id),customer=await actor(customerLogin.id);
    const id='00000000-0000-4000-9000-000000000071';
    const input={fromDate:'2026-11-29',untilDate:'2026-11-30',batchSize:1};
    await assert.rejects(()=>startAdminLedgerScan(t.db,customer,id,input),{status:403});
    assert.equal((await startAdminLedgerScan(t.db,admin,id,input)).created,true);
    assert.equal((await startAdminLedgerScan(t.db,admin,id,input)).created,false);
    await assert.rejects(()=>advanceAdminLedgerScan(t.db,customer,id,0),{status:403});
    await assert.rejects(()=>readAdminLedgerScan(t.db,customer,id),{status:403});
    const pair=await Promise.all([advanceAdminLedgerScan(t.db,admin,id,0),advanceAdminLedgerScan(t.db,admin,id,0)]);
    assert.equal(pair.filter(p=>p.advanced).length,1);
    const run=await readAdminLedgerScan(t.db,admin,id);
    assert.equal(run.pageVersion,1);assert.equal(run.bankOutcomeConfirmed,false);
    const audit=await t.db.query<{action:string;actor_id:string}>('select action,actor_id from audit_log where target=$1 order by id',[id]);
    assert.deepEqual(audit,[{action:'ledger_scan.started',actor_id:admin.id},{action:'ledger_scan.page_committed',actor_id:admin.id}]);
    await t.db.query("update users set admin_preview_until=now()+interval '1 hour' where id=$1",[admin.id]);
    await assert.rejects(()=>readAdminLedgerScan(t.db,admin,id),{status:403});
    await t.db.query("update users set admin_preview_until=null, status='blocked' where id=$1",[admin.id]);
    await assert.rejects(()=>advanceAdminLedgerScan(t.db,admin,id,1),{status:403});
    await assert.rejects(()=>startAdminLedgerScan(t.db,admin,id,input),{status:403});
  }finally{await t.close();}
});
