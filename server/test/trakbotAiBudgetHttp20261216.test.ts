import assert from 'node:assert/strict';
import test from 'node:test';
import { setup, ok } from './helpers.ts';
import { config } from '../src/config.ts';

test('TrakBot: only unresolved prompts reserve five concurrent AI attempts; local lookup remains usable',async()=>{
  const t=await setup();
  const originalFetch=globalThis.fetch;
  const settings={...config.trakbot};
  const calls:string[]=[];
  try {
    const a=await t.login('+79997774447','client');
    const b=await t.login('+79997774448','client');
    const performer=await t.login('+79997774449','master');
    Object.assign(config.trakbot,{llmEnabled:true,llmModel:'fixture',llmApiKey:'fixture-not-a-credential',llmTransport:'api'});
    globalThis.fetch=(async (input,init)=>{
      const url=new URL(input instanceof Request ? input.url : input);
      if(url.origin==='https://api.openai.com'&&url.pathname==='/v1/responses'){
        calls.push(String(init?.body));
        return new Response(JSON.stringify({output:[{content:[{type:'output_text',text:'part'}]}]}));
      }
      assert.ok(['127.0.0.1','localhost','[::1]'].includes(url.hostname),'no real external calls');
      return originalFetch(input,init);
    }) as typeof fetch;
    const send=(token:string,message:string,allowAiProcessing=true)=>t.api('POST','/api/trakbot/answer',{message,allowAiProcessing},token);
    ok(await send(a.token,'Где открыть магазин запчастей?'));
    ok(await send(a.token,'SPN 100 FMI 1'));
    ok(await send(a.token,'Проблема с тормозами, где магазин запчастей?'));
    const noConsent=ok(await send(a.token,'Штука вроде фильтра',false));
    assert.equal(noConsent.aiUsed,false);
    assert.deepEqual(noConsent.aiQuota,{today:0,dayLimit:5,month:0,monthLimit:30,available:true});
    assert.equal(calls.length,0);
    const results=await Promise.all(Array.from({length:6},()=>send(a.token,'Штука вроде фильтра, меня зовут Александр')));
    assert.ok(results.every(r=>r.status===200));
    assert.equal(results.filter(r=>r.body?.aiUsed===true).length,5);
    assert.equal(calls.length,5);
    const after=ok(await t.api('GET','/api/trakbot/messages',undefined,a.token));
    assert.deepEqual(after.aiQuota,{today:5,dayLimit:5,month:5,monthLimit:30,available:false});
    assert.equal((await t.api('GET','/api/trakbot/messages')).status,401);
    const history=after.messages as Array<{role:string;ai_assisted?:boolean}>;
    assert.equal(history.filter(m=>m.role==='bot'&&m.ai_assisted===true).length,5);
    assert.ok(history.filter(m=>m.role==='user').every(m=>m.ai_assisted===false));
    assert.ok(calls.every(call=>!call.includes('Александр')&&!call.includes('зовут')&&call.includes('фильтр')));
    await t.db.query("update trakbot_request_attempts set requested_at=now()-interval '2 minutes' where user_id=$1",[a.id]);
    ok(await t.api('DELETE','/api/trakbot/messages',undefined,a.token));
    assert.equal(ok(await send(a.token,'Штука вроде фильтра')).aiUsed,false);
    assert.equal(ok(await send(a.token,'Где открыть магазин запчастей?')).message.action_path,'/shop');
    assert.equal(ok(await send(b.token,'Штука вроде фильтра')).aiUsed,true);
    assert.equal(calls.length,6);
    // Prior months no longer count, even if a fixture manipulates request timestamps.
    await t.db.query(`update trakbot_request_attempts
       set ai_reserved_at=(date_trunc('month',now() at time zone 'Europe/Moscow') at time zone 'Europe/Moscow')-interval '2 days'
       where user_id=$1 and ai_used`,[a.id]);
    assert.equal(ok(await send(a.token,'Штука вроде фильтра')).aiUsed,true);
    assert.equal(calls.length,7);

    const archive=async(provider:string)=>{
      const order=(await t.db.one<{id:string}>(`insert into orders
        (client_id,created_by,service,status,performer_id,payment_method,completed_at)
        values($1,$1,'diag','completed',$2,'invoice',now()) returning id`,[b.id,performer.id]))!;
      const pay=(await t.db.one<{id:string}>(`insert into payments
        (order_id,kind,method,amount,client_fee,total,status,provider,idempotency_key)
        values($1::uuid,'work','invoice',100,0,100,'captured',$2,$1::uuid::text||':fixture') returning id`,[order.id,provider]))!;
      await t.db.query("insert into ledger_entries(order_id,payment_id,account,amount,kind) values($1,$2,'client',-100,'payment')",[order.id,pay.id]);
      await t.db.query("insert into audit_log(action,target) values('invoice.paid',$1)",[pay.id]);
      return pay.id;
    };
    const quota=async(token:string)=>ok(await t.api('GET','/api/trakbot/messages',undefined,token)).aiQuota;
    await archive('mock');
    await archive('invoice');
    assert.equal((await quota(b.token)).dayLimit,5);
    const refundable=await archive('invoice');
    assert.deepEqual(await quota(b.token),{today:1,dayLimit:10,month:1,monthLimit:120,available:true});
    assert.equal((await quota(a.token)).dayLimit,5);
    await t.db.query("update payments set status='partially_refunded',refunded_amount=1 where id=$1",[refundable]);
    assert.equal((await quota(b.token)).monthLimit,30);

    await t.db.query(`insert into trakbot_request_attempts(user_id,requested_at,ai_used,ai_reserved_at)
      select $1::uuid,now()-interval '2 days',true,(date_trunc('month',now() at time zone 'Europe/Moscow') at time zone 'Europe/Moscow')
      from generate_series(1,30)`,[b.id]);
    assert.equal((await quota(b.token)).available,false);
    assert.equal(ok(await send(b.token,'Штука вроде фильтра')).aiUsed,false);
    assert.equal(calls.length,7);

    await t.db.query(`insert into trakbot_ai_quota_days(msk_day,used)
      values((now() at time zone 'Europe/Moscow')::date,100)
      on conflict(msk_day) do update set used=excluded.used`);
    assert.equal((await quota(a.token)).available,false);
    assert.equal(ok(await send(a.token,'Штука вроде фильтра')).aiUsed,false);
    assert.equal(ok(await send(a.token,'Где открыть магазин запчастей?')).message.action_path,'/shop');
    assert.equal(calls.length,7);
  } finally {
    globalThis.fetch=originalFetch;
    Object.assign(config.trakbot,settings);
    await t.close();
  }
});
