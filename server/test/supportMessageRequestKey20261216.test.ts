import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';

test('HTTP/PG: concurrent support message retries preserve exactly one message and inbox',async()=>{
 const t=await setup();
 try{
  const owner=await t.login('+79997774111');
  const admin=await t.login('+79990000001');
  const stranger=await t.login('+79997774112');
  const th=ok(await t.api('POST','/api/support',{topic:'Другое',text:'Исходное обращение'},owner.token));
  const path='/api/support/'+th.id+'/messages';
  const requestKey='1a111111-1111-4111-8111-111111111111';
  const payload={body:'Проверка повторной отправки',requestKey};
  const results=await Promise.all(Array.from({length:4},()=>t.api('POST',path,payload,owner.token)));
  for(const r of results){assert.equal(r.status,200);assert.deepEqual(r.body.messageReceipt,{ticketId:th.id,requestKey});}
  const thread=ok(await t.api('GET','/api/support/'+th.id,undefined,owner.token));
  assert.equal(thread.messages.filter((m:any)=>m.body===payload.body).length,1);
  const count=await t.db.one<{n:number}>(`select count(*)::int as n from notifications where user_id=$1
    and kind='support' and data->>'ticketId'=$2 and title like 'Новое сообщение%'`,[admin.id,th.id]);
  assert.equal(count?.n,1);
  assert.equal((await t.api('POST',path,{...payload,body:'Другой текст'},owner.token)).status,409);
  assert.equal((await t.api('POST',path,payload,stranger.token)).status,403);
  assert.equal((await t.api('POST',path,{...payload,requestKey:'invalid'},owner.token)).status,400);
  // Same UUID by another authorized sender is a different operation.
  ok(await t.api('POST',path,{...payload,body:'Ответ специалиста'},admin.token));
  ok(await t.api('POST','/api/support/'+th.id+'/close',{},owner.token));
  const replay=ok(await t.api('POST',path,payload,owner.token));
  assert.deepEqual(replay.messageReceipt,{ticketId:th.id,requestKey});
  assert.equal(replay.status,'closed');
  assert.equal((await t.api('POST',path,{...payload,requestKey:'2a222222-2222-4222-8222-222222222222'},owner.token)).status,409);
  const closed=ok(await t.api('GET','/api/support/'+th.id,undefined,owner.token));
  assert.equal(closed.status,'closed');
  assert.equal(closed.messages.filter((m:any)=>m.body===payload.body).length,1);
 }finally{await t.close();}
});
