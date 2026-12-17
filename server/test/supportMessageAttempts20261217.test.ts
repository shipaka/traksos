import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup,ok} from './helpers.ts';

test('support reply: one durable message and inbox notice per acknowledged attempt',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const owner=await t.login('+79996663341');
    const outsider=await t.login('+79996663342');
    const admin=await t.login('+79990000001');
    const ticket=ok(await t.api('POST','/api/support',{topic:'Другое',text:'Исходное обращение'},owner.token));
    const path='/api/support/'+ticket.id+'/message-attempts';
    const attempt={attemptId:randomUUID(),body:'Повторяемое сообщение'};
    const metrics=()=>t.db.one<{messages:number;notices:number}>(`select
      (select count(*)::int from support_messages where ticket_id=$1::uuid and sender_id=$2 and body=$3) as messages,
      (select count(*)::int from notifications where kind='support' and data->>'ticketId'=$1::uuid::text
         and body=$3) as notices`,[ticket.id,owner.id,attempt.body]);
    assert.equal((await t.api('POST',path,attempt,outsider.token)).status,403);
    for(const result of await Promise.all(Array.from({length:5},()=>t.api('POST',path,attempt,owner.token)))){
      assert.deepEqual(ok(result),{accepted:true,attemptId:attempt.attemptId});
    }
    assert.deepEqual(await metrics(),{messages:1,notices:1});
    assert.equal((await t.api('POST',path,{...attempt,body:'Другой текст'},owner.token)).status,409);
    assert.deepEqual(await metrics(),{messages:1,notices:1});
    const repeated={...attempt,attemptId:randomUUID()};
    assert.deepEqual(ok(await t.api('POST',path,repeated,owner.token)),{accepted:true,attemptId:repeated.attemptId});
    assert.deepEqual(await metrics(),{messages:2,notices:2});
    const legacy=ok(await t.api('POST','/api/support/'+ticket.id+'/messages',{body:'Старый клиент'},owner.token));
    assert.ok(legacy.messages.some((m:{body:string})=>m.body==='Старый клиент'));
    assert.ok(!JSON.stringify(legacy).includes(attempt.attemptId),'No private replay keys in thread output');
    ok(await t.api('POST','/api/support/'+ticket.id+'/close',{},admin.token));
    assert.deepEqual(ok(await t.api('POST',path,attempt,owner.token)),{accepted:true,attemptId:attempt.attemptId});
    assert.equal((await t.api('POST',path,{...attempt,attemptId:randomUUID()},owner.token)).status,409);
    assert.deepEqual(await metrics(),{messages:2,notices:2});
  }finally{await t.close();}
});
