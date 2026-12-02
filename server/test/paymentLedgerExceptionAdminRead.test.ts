import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
import type {AuthUser} from '../src/http/router.ts';
import {listPaymentLedgerExceptions,paymentLedgerExceptionDetail} from '../src/services/paymentLedgerExceptionAdminRead.ts';

test('financial exception reads are bounded, private and revalidate live admin rights', {timeout:60000},async()=>{
  const t=await setup();
  try{
    const owner=await t.login('+79996663931');
    const adminUser=await t.login('+79990000001');
    const actor=async(id:string)=>{
      const a=await t.db.one<AuthUser>('select id,phone,name,roles,status,owner_id from users where id=$1',[id]);
      assert.ok(a);return a;
    };
    const admin=await actor(adminUser.id);
    assert.ok(admin.roles.includes('admin'));
    const customer=await actor(owner.id);
    const order=ok(await t.api('POST','/api/orders',{service:'consult'},owner.token)).order;
    const ids:string[]=[];
    for(let i=0;i<2;i++){
      const p=await t.db.one<{id:string}>(`insert into payments(order_id,kind,method,amount,client_fee,total,status,provider,provider_payment_id,idempotency_key)
        values($1,'consult','invoice',10000,500,10500,'captured','manual',$2,$3) returning id`,[order.id,'secret-provider-ref-'+i,'admin-read-fixture-'+i]);
      assert.ok(p);ids.push(p.id);
      await t.db.query('insert into payment_ledger_exception_cases(payment_id) values($1)',[p.id]);
      await t.db.query(`insert into payment_ledger_exception_evidence(payment_id,reason,gross_recorded_minor,linked_balance_minor)
        values($1,'linked_posting_mismatch','10500','1'),($1,'invalid_recorded_total','','')`,[p.id]);
    }
    await assert.rejects(()=>listPaymentLedgerExceptions(t.db,customer),{status:403});
    const list=await listPaymentLedgerExceptions(t.db,admin,1);
    assert.equal(list.items.length,1);assert.equal(list.truncated,true);
    assert.equal(list.bankOutcomeConfirmed,false);
    const detail=await paymentLedgerExceptionDetail(t.db,admin,ids[0]!,2);
    assert.equal(detail.distinctEvidence,'2');assert.equal(detail.truncated,false);
    assert.ok(detail.evidence.some((x:any)=>x.grossRecordedMinor===null&&x.linkedBalanceMinor===null));
    assert.ok(detail.evidence.some((x:any)=>x.linkedBalanceMinor==='1'));
    assert.equal((await paymentLedgerExceptionDetail(t.db,admin,ids[0]!,1)).truncated,true);
    assert.ok(!JSON.stringify(detail).includes('secret-provider-ref'));
    await assert.rejects(()=>paymentLedgerExceptionDetail(t.db,admin,'bad'),{status:400});
    await assert.rejects(()=>listPaymentLedgerExceptions(t.db,admin,201),{status:400});
    await t.db.query("update users set status='blocked' where id=$1",[admin.id]);
    await assert.rejects(()=>listPaymentLedgerExceptions(t.db,admin),{status:403});
    await assert.rejects(()=>paymentLedgerExceptionDetail(t.db,admin,ids[0]!),{status:403});
  }finally{await t.close();}
});
