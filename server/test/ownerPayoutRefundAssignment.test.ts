import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup} from './helpers.ts';
import type {AuthUser} from '../src/http/router.ts';
import {readPaymentReviewAssignment,setPaymentReviewAssignment,readPaymentReviewQueue} from '../src/services/ownerPaymentReviewAssignment.ts';

test('payout review requires a failed payout or explicit unknown transfer evidence',{timeout:60000},async()=>{
  const t=await setup();
  try{
    if(t.db.driver!=='pg')return;
    const admin=await t.login('+79990000001'),client=await t.login('+79991117771'),master=await t.login('+79991117772','master');
    const a=(await t.db.one<AuthUser>('select * from users where id=$1',[admin.id]))!;
    const make=async(status:string)=>{
      const order=(await t.db.one<{id:string}>("insert into orders(client_id,created_by,performer_id,service,zone_id,status) values($1,$1,$2,'electric','spb','completed') returning id",[client.id,master.id]))!;
      return (await t.db.one<{id:string}>("insert into payouts(order_id,performer_id,amount,commission,provider,status) values($1,$2,100000,5000,'mock',$3) returning id",[order.id,master.id,status]))!.id;
    };
    const pending=await make('pending'),ordinary=await make('processing'),unknown=await make('processing'),failed=await make('failed'),paid=await make('paid');
    await t.db.query("insert into audit_log(actor_id,action,target,data) values($1,'payout.unknown_status',$2,'{}')",[admin.id,unknown]);
    const queue=await readPaymentReviewQueue(t.db,a,'admin_queue');
    assert.deepEqual(queue.items.map(x=>x.caseId).sort(),['payout_'+unknown,'payout_'+failed].sort());
    for(const id of [pending,ordinary,paid])assert.equal((await readPaymentReviewAssignment(t.db,a,'payout_'+id)).routing,'source_not_in_review');
    const id='payout_'+unknown,before=await t.db.one('select * from payouts where id=$1',[unknown]);
    const initial=await readPaymentReviewAssignment(t.db,a,id);
    const input={requestId:randomUUID(),sourceVersion:initial.sourceVersion!,expectedLastAssignmentId:null,assigneeId:admin.id};
    const results=await Promise.all(Array.from({length:4},()=>setPaymentReviewAssignment(t.db,a,id,input)));
    assert.equal(results.filter(r=>!r.replayed).length,1);
    assert.deepEqual(await t.db.one('select * from payouts where id=$1',[unknown]),before);
    await t.db.query("insert into audit_log(actor_id,action,target,data) values($1,'payout.unknown_status',$2,'{}')",[admin.id,unknown]);
    assert.equal((await readPaymentReviewAssignment(t.db,a,id)).routing,'admin_queue');
    await assert.rejects(setPaymentReviewAssignment(t.db,a,id,{...input,requestId:randomUUID()}),{status:409});
    await t.db.query("update payouts set status='paid',paid_at=now() where id=$1",[unknown]);
    assert.equal((await readPaymentReviewAssignment(t.db,a,id)).routing,'source_not_in_review');
    assert.equal((await setPaymentReviewAssignment(t.db,a,id,input)).replayed,true);
  }finally{await t.close();}
});

test('refund assignment covers explicit uncertainty only and leaves refund requests untouched',async()=>{
  const t=await setup();
  try{
    if(t.db.driver!=='pg')return;
    const admin=await t.login('+79990000001'),client=await t.login('+79991117771');
    const a=(await t.db.one<AuthUser>('select * from users where id=$1',[admin.id]))!;
    const order=(await t.db.one<{id:string}>("insert into orders(client_id,created_by,service,zone_id,status) values($1,$1,'electric','spb','searching') returning id",[client.id]))!;
    const payment=(await t.db.one<{id:string}>("insert into payments(order_id,kind,method,amount,client_fee,total,provider,idempotency_key) values($1,'call_out','card',10000,500,10500,'mock',$2) returning id",[order.id,order.id+':fixture']))!;
    const ids:Record<string,string>={};
    for(const status of ['processing','pending','needs_review','succeeded','failed']){
      ids[status]=(await t.db.one<{id:string}>("insert into payment_refund_requests(payment_id,requested_by,idempotency_key,amount,source_account,reason,status) values($1,$2,$3,100,'platform','private fixture',$4) returning id",[payment.id,admin.id,randomUUID(),status]))!.id;
    }
    const queue=await readPaymentReviewQueue(t.db,a,'admin_queue');
    const id='refund_'+ids.needs_review;
    assert.deepEqual(queue.items.map(x=>x.caseId),[id]);
    assert.equal(JSON.stringify(queue).includes('private fixture'),false);
    const before=await t.db.one('select * from payment_refund_requests where id=$1',[ids.needs_review]);
    const first=await readPaymentReviewAssignment(t.db,a,id);
    await setPaymentReviewAssignment(t.db,a,id,{requestId:randomUUID(),sourceVersion:first.sourceVersion!,expectedLastAssignmentId:null,assigneeId:admin.id});
    assert.deepEqual(await t.db.one('select * from payment_refund_requests where id=$1',[ids.needs_review]),before);
    await t.db.query("update payment_refund_requests set status='succeeded',resolved_at=now() where id=$1",[ids.needs_review]);
    assert.equal((await readPaymentReviewQueue(t.db,a)).items.length,0);
  }finally{await t.close();}
});
