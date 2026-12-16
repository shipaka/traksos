import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';

test('HTTP/PG: standalone creation key survives concurrent requests, closure and lost replies',async()=>{
 const t=await setup();
 try{
  const owner=await t.login('+79997774121');
  const other=await t.login('+79997774122');
  const admin=await t.login('+79990000001');
  const path='/api/support';
  const createKey='3a333333-3333-4333-8333-333333333333';
  const payload={topic:'Другое',text:'Проверка безопасного создания обращения',createKey};
  assert.deepEqual(ok(await t.api('GET','/api/support/create-capability',undefined,owner.token)),{standaloneCreateKeys:true,deliveryCreateKeys:true});
  const replies=await Promise.all(Array.from({length:4},()=>t.api('POST',path,payload,owner.token)));
  const threads=replies.map(ok);
  const id=threads[0].id;
  for(const th of threads){
   assert.equal(th.id,id);
   assert.deepEqual(th.createReceipt,{ticketId:id,createKey});
   assert.equal(th.messages.length,1);
  }
  assert.equal(threads.filter(x=>x.replayed===false).length,1);
  const tickets=await t.db.one<{n:number}>('select count(*)::int as n from support_tickets where user_id=$1 and standalone_create_key=$2::uuid',[owner.id,createKey]);
  assert.equal(tickets?.n,1);
  const inbox=await t.db.one<{n:number}>(`select count(*)::int as n from notifications where user_id=$1
    and kind='support' and data->>'ticketId'=$2`,[admin.id,id]);
  assert.equal(inbox?.n,1);
  assert.equal((await t.api('POST',path,{...payload,text:'Другой текст'},owner.token)).status,409);
  assert.equal((await t.api('POST',path,{...payload,topic:'Не работает приложение'},owner.token)).status,409);
  assert.equal((await t.api('POST',path,{...payload,createKey:'bad'},owner.token)).status,400);
  assert.equal((await t.api('POST',path,{...payload,orderId:'5a555555-5555-4555-8555-555555555555'},owner.token)).status,400);
  const otherThread=ok(await t.api('POST',path,payload,other.token));
  assert.notEqual(otherThread.id,id);
  assert.equal((await t.api('GET',path+'/'+id,undefined,other.token)).status,403);
  ok(await t.api('POST',path+'/'+id+'/close',{},owner.token));
  const replay=ok(await t.api('POST',path,payload,owner.token));
  assert.equal(replay.id,id);
  assert.equal(replay.status,'closed');
  assert.equal(replay.replayed,true);
  assert.deepEqual(replay.createReceipt,{ticketId:id,createKey});
  assert.equal(replay.messages.filter((m:any)=>m.body===payload.text).length,1);
  const newThread=ok(await t.api('POST',path,{...payload,createKey:'4a444444-4444-4444-8444-444444444444'},owner.token));
  assert.notEqual(newThread.id,id);
  const legacy=ok(await t.api('POST',path,{topic:payload.topic,text:payload.text},owner.token));
  assert.notEqual(legacy.id,id);
 }finally{await t.close();}
});

test('HTTP/PG: failed durable intake rolls back keyed ticket and allows same key retry',async()=>{
 const t=await setup();
 try{
  const owner=await t.login('+79997774123');
  await t.login('+79990000001');
  const createKey='6a666666-6666-4666-8666-666666666666';
  const payload={topic:'Другое',text:'Проверка атомарности создания',createKey};
  await t.db.exec(`
   create function reject_standalone_support_inbox() returns trigger language plpgsql as $$
   begin
    if new.kind='support' then raise exception 'synthetic support inbox failure'; end if;
    return new;
   end; $$;
   create trigger reject_standalone_support_inbox before insert on notifications
    for each row execute function reject_standalone_support_inbox();
  `);
  const failed=await t.api('POST','/api/support',payload,owner.token);
  assert.ok(failed.status>=400);
  const missing=await t.db.one('select id from support_tickets where user_id=$1 and standalone_create_key=$2::uuid',[owner.id,createKey]);
  assert.equal(missing,null);
  await t.db.exec('drop trigger reject_standalone_support_inbox on notifications; drop function reject_standalone_support_inbox();');
  const created=ok(await t.api('POST','/api/support',payload,owner.token));
  assert.equal(created.replayed,false);
  assert.equal(created.messages.length,1);
  assert.deepEqual(created.createReceipt,{ticketId:created.id,createKey});
 }finally{await t.close();}
});
