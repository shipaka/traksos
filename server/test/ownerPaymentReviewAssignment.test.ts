import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup} from './helpers.ts';
import type {AuthUser} from '../src/http/router.ts';
import {readPaymentReviewAssignment,setPaymentReviewAssignment,readPaymentReviewQueue} from '../src/services/ownerPaymentReviewAssignment.ts';

test('financial assignment is admin-only, deduplicated and leaves payment state intact',{timeout:60000},async()=>{
  const t=await setup();
  try{
    if(t.db.driver!=='pg')return;
    const admin=await t.login('+79990000001'),worker=await t.login('+79991117771'),client=await t.login('+79991117772');
    await t.db.query("update users set roles=array['moderator']::text[] where id=$1",[worker.id]);
    const user=async(id:string)=>(await t.db.one<AuthUser>('select * from users where id=$1',[id]))!;
    const a=await user(admin.id),m=await user(worker.id);
    const order=(await t.db.one<{id:string}>("insert into orders(client_id,created_by,service,zone_id,status) values($1,$1,'electric','spb','searching') returning id",[client.id]))!;
    const payment=(await t.db.one<{id:string}>("insert into payments(order_id,kind,method,amount,client_fee,total,provider,idempotency_key) values($1,'call_out','card',10000,500,10500,'mock',$2) returning id",[order.id,order.id+':fixture']))!;
    await t.db.query("insert into payment_create_intents(payment_id,order_id,request,status) values($1,$2,$3::jsonb,'needs_review')",[payment.id,order.id,JSON.stringify({privatePayload:'fixture-secret'})]);
    const caseId='create_'+payment.id;
    const initial=await readPaymentReviewAssignment(t.db,a,caseId);
    assert.equal(initial.routing,'admin_queue');
    const p={requestId:randomUUID(),sourceVersion:initial.sourceVersion!,expectedLastAssignmentId:null,assigneeId:admin.id};
    await assert.rejects(readPaymentReviewQueue(t.db,m),{status:403});
    await assert.rejects(setPaymentReviewAssignment(t.db,a,caseId,{...p,assigneeId:worker.id}),{status:409});
    const before=await t.db.one('select * from payment_create_intents where payment_id=$1',[payment.id]);
    const r=await Promise.all(Array.from({length:5},()=>setPaymentReviewAssignment(t.db,a,caseId,p)));
    assert.equal(r.filter(x=>!x.replayed).length,1);
    assert.deepEqual(await t.db.one('select * from payment_create_intents where payment_id=$1',[payment.id]),before);
    const mine=await readPaymentReviewQueue(t.db,a);
    assert.equal(mine.items[0].caseId,caseId);
    assert.equal(JSON.stringify(mine).includes('fixture-secret'),false);
    assert.equal((await readPaymentReviewQueue(t.db,a,'admin_queue')).items.length,0);
    await t.db.query("update payment_create_intents set attempts=attempts+1,updated_at=clock_timestamp() where payment_id=$1",[payment.id]);
    assert.equal((await readPaymentReviewAssignment(t.db,a,caseId)).routing,'admin_queue');
    await assert.rejects(setPaymentReviewAssignment(t.db,a,caseId,{...p,requestId:randomUUID()}),{status:409});
    await t.db.query("update payment_create_intents set status='ready' where payment_id=$1",[payment.id]);
    assert.equal((await readPaymentReviewQueue(t.db,a,'admin_queue')).items.length,0);
    assert.equal((await setPaymentReviewAssignment(t.db,a,caseId,p)).replayed,true);
    await t.db.query("update users set admin_preview_until=now()+interval '1 hour' where id=$1",[admin.id]);
    await assert.rejects(readPaymentReviewQueue(t.db,a),{status:403});
  }finally{await t.close();}
});

test('typed identity rejects invalid sources and ordinary pending intent cannot be assigned',async()=>{
  const t=await setup();
  try{
    if(t.db.driver!=='pg')return;
    const admin=await t.login('+79990000001'),client=await t.login('+79991117772');
    const a=(await t.db.one<AuthUser>('select * from users where id=$1',[admin.id]))!;
    const order=(await t.db.one<{id:string}>("insert into orders(client_id,created_by,service,zone_id,status) values($1,$1,'electric','spb','searching') returning id",[client.id]))!;
    const payment=(await t.db.one<{id:string}>("insert into payments(order_id,kind,method,amount,client_fee,total,provider,idempotency_key) values($1,'call_out','card',10000,500,10500,'mock',$2) returning id",[order.id,order.id+':fixture']))!;
    await t.db.query("insert into payment_create_intents(payment_id,order_id,request) values($1,$2,'{}'::jsonb)",[payment.id,order.id]);
    assert.equal((await readPaymentReviewQueue(t.db,a,'admin_queue')).items.length,0);
    assert.equal((await readPaymentReviewAssignment(t.db,a,'create_'+payment.id)).routing,'source_not_in_review');
    await assert.rejects(setPaymentReviewAssignment(t.db,a,'create_'+payment.id,{requestId:randomUUID(),sourceVersion:'a'.repeat(32),expectedLastAssignmentId:null,assigneeId:admin.id}),{status:409});
    await assert.rejects(readPaymentReviewAssignment(t.db,a,'payout_'+payment.id),{status:400});
  }finally{await t.close();}
});
