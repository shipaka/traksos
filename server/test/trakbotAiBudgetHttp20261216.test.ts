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
    ok(await send(a.token,'Штука вроде фильтра',false));
    assert.equal(calls.length,0);
    const results=await Promise.all(Array.from({length:6},()=>send(a.token,'Штука вроде фильтра, меня зовут Александр')));
    assert.ok(results.every(r=>r.status===200));
    assert.equal(results.filter(r=>r.body?.aiUsed===true).length,5);
    assert.equal(calls.length,5);
    const history=ok(await t.api('GET','/api/trakbot/messages',undefined,a.token)).messages as Array<{role:string;ai_assisted?:boolean}>;
    assert.equal(history.filter(m=>m.role==='bot'&&m.ai_assisted===true).length,5);
    assert.ok(history.filter(m=>m.role==='user').every(m=>m.ai_assisted===false));
    assert.ok(calls.every(call=>!call.includes('Александр')&&!call.includes('зовут')&&call.includes('фильтр')));
    await t.db.query("update trakbot_request_attempts set requested_at=now()-interval '2 minutes' where user_id=$1",[a.id]);
    ok(await t.api('DELETE','/api/trakbot/messages',undefined,a.token));
    assert.equal(ok(await send(a.token,'Штука вроде фильтра')).aiUsed,false);
    assert.equal(ok(await send(a.token,'Где открыть магазин запчастей?')).message.action_path,'/shop');
    assert.equal(ok(await send(b.token,'Штука вроде фильтра')).aiUsed,true);
    assert.equal(calls.length,6);
    await t.db.query("update trakbot_request_attempts set requested_at=now()-interval '2 days' where user_id=$1",[a.id]);
    assert.equal(ok(await send(a.token,'Штука вроде фильтра')).aiUsed,true);
    assert.equal(calls.length,7);
  } finally {
    globalThis.fetch=originalFetch;
    Object.assign(config.trakbot,settings);
    await t.close();
  }
});
