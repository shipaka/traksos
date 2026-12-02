import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chatRecipients, chatPushHint, redactPerformerSystemMessage } from '../src/services/chatRecipients.ts';
import { ChatService } from '../src/services/chat.ts';
import { OrdersService } from '../src/services/orders.ts';
import type { Db, Queryable } from '../src/db/index.ts';
import type { AuthUser } from '../src/http/router.ts';

const recipients=[{id:'owner',audience:'client'},{id:'worker',audience:'performer'}];
const order={id:'order',client_id:'owner',created_by:'driver',performer_id:'worker',
  vehicle_id:'vehicle',service:'diag',status:'working',number:42};
const owner:AuthUser={id:'owner',phone:'+79996662201',name:null,roles:['client'],status:'active',owner_id:null};
const secret='synthetic confidential text';

test('chat-specific audience query binds current order, roles, lifecycle and assignment',async()=>{
  const q={query:async(sql:string,params:unknown[])=>{
    assert.deepEqual(params,['order']);
    for(const fragment of ["o.id=$1","u.status='active'","u.deleted_at is null",
      'u.admin_preview_until>clock_timestamp()',"'client'=any(u.roles)",'u.owner_id is null',
      "u.roles && array['master','tow','service']","'driver'=any(u.roles)",
      'u.owner_id=o.client_id','v.driver_id=u.id','o.vehicle_id is null or v.id=o.vehicle_id'])
      assert.ok(sql.includes(fragment),fragment);
    return recipients;
  }} as unknown as Queryable;
  assert.deepEqual(await chatRecipients(q,'order'),recipients);
});

test('generic chat push contains no sender, order number or body preview',()=>{
  const msg=chatPushHint('order');
  assert.deepEqual(msg,{kind:'normal',title:'TrakSOS',body:'Новое сообщение в чате. Откройте приложение.',data:{orderId:'order'}});
});

test('performer redaction preserves original data and nonfinancial messages',()=>{
  for(const body of ['Исполнитель закрыл выезд: 12 345 ₽','Сумма 12 345,00 ₽']){
    const source={id:1,kind:'system',body};
    const result=redactPerformerSystemMessage(source);
    assert.notEqual(result.body,body);
    assert.equal(result.id,1);
    assert.equal(source.body,body);
  }
  const ordinary={kind:'text',body:'Сумма 10 ₽'};
  assert.equal(redactPerformerSystemMessage(ordinary),ordinary);
  const system={kind:'system',body:'Исполнитель выехал'};
  assert.equal(redactPerformerSystemMessage(system),system);
});

function sendFixture(audienceFails=false){
  const events:any[]=[],pushes:any[]=[];
  const message={id:1,order_id:'order',sender_id:'owner',body:secret,kind:'text'};
  const q={
    one:async(sql:string)=>{
      if(sql.includes('from orders where id='))return order;
      if(sql.includes('from users where id='))return owner;
      if(sql.includes('from sessions s'))return {ok:1};
      if(sql.includes('insert into chat_messages'))return message;
      return null;
    },
  };
  const db={tx:async(fn:any)=>fn(q),query:async()=>{
    if(audienceFails)throw Error('synthetic unavailable');
    return recipients;
  }} as unknown as Db;
  const notifier={live:(ids:unknown,event:unknown)=>events.push({ids,event}),
    notify:async(ids:unknown,event:unknown,msg:unknown)=>pushes.push({ids,event,msg})};
  const service=new ChatService(db,{get:async()=>({suspiciousWords:[]})} as any,
    notifier as any,{mustSee:async()=>order} as any);
  return {service,events,pushes};
}

test('actual send uses scoped fanout and generic inbox/push contract',async()=>{
  const f=sendFixture();
  const result=await f.service.post(owner,'order',secret,'text','a'.repeat(64));
  assert.equal(result.body,secret);
  assert.deepEqual(f.events[0].ids,['owner','worker']);
  assert.deepEqual(f.pushes[0].ids,['worker']);
  assert.equal(f.pushes[0].event.type,'chat_push');
  assert.deepEqual(f.pushes[0].msg,chatPushHint('order'));
  assert.ok(!JSON.stringify(f.pushes).includes(secret));
});

test('recipient lookup failure does not turn committed chat into a retryable failure',async()=>{
  const f=sendFixture(true);
  assert.equal((await f.service.post(owner,'order',secret,'text','a'.repeat(64))).id,1);
  assert.deepEqual(f.events,[]);
  assert.deepEqual(f.pushes,[]);
});

test('actual system-message method sends different legacy projections by audience',async()=>{
  const events:any[]=[];
  const original={id:1,order_id:'order',kind:'system',body:'Сумма 12 345 ₽'};
  // The actual method uses only these two dependencies.
  const instance=Object.create(OrdersService.prototype);
  instance.db={one:async()=>original,query:async()=>recipients};
  instance.notifier={live:(ids:unknown,event:unknown)=>events.push({ids,event})};
  await instance.systemMessage('order',original.body);
  assert.deepEqual(events[0].ids,['owner']);
  assert.equal(events[0].event.message.body,original.body);
  assert.deepEqual(events[1].ids,['worker']);
  assert.notEqual(events[1].event.message.body,original.body);
  assert.equal(original.body,'Сумма 12 345 ₽');
});
