import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup,ok} from './helpers.ts';

test('insurance conversation returns replay keys only to their sender',async()=>{
  const t=await setup();
  try{
    const owner=await t.login('+79997809521'), agent=await t.login('+79997809522');
    await t.db.query("update users set roles=array['insurer']::text[] where id=$1",[agent.id]);
    const agentFresh=await t.login('+79997809522');
    const vehicle=await t.db.one<{id:string}>(`insert into vehicles(owner_id,brand,model,year) values($1,'Scania','R',2019) returning id`,[owner.id]);
    assert.ok(vehicle);
    const row=await t.db.one<{id:string}>(`insert into vehicle_service_requests(owner_id,requested_by,vehicle_id,kind,status,insurance_stage,assigned_to,comment)
      values($1,$1,$2,'insurance','sent_to_partner','preparing',$3,'Синтетическая заявка') returning id`,[owner.id,vehicle.id,agent.id]);
    assert.ok(row);
    const base='/api/insurance/requests/'+row.id;
    const ownerKey=randomUUID(),agentKey=randomUUID();
    const messages=(token:string)=>t.api('GET',base,undefined,token).then(ok).then(data=>data.messages);
    const send=(token:string,key:string,body:string)=>t.api('POST',base+'/messages',{requestKey:key,message:body},token);
    const sent=ok(await send(owner.token,ownerKey,'Учебное сообщение владельца'));
    assert.equal(ok(await send(owner.token,ownerKey,'Учебное сообщение владельца')).id,sent.id);
    assert.equal((await send(owner.token,ownerKey,'Изменённый текст')).status,400);
    ok(await send(agentFresh.token,agentKey,'Учебный ответ партнёра'));
    const o=await messages(owner.token),a=await messages(agentFresh.token);
    assert.deepEqual(o.map((m:any)=>[m.sender,m.request_key]),[['you',ownerKey],['agent',null]]);
    assert.deepEqual(a.map((m:any)=>[m.sender,m.request_key]),[['client',null],['you',agentKey]]);
    assert.equal((await t.db.one<{n:number}>('select count(*)::int n from insurance_thread_messages where request_id=$1',[row.id]))?.n,2);
  }finally{await t.close();}
});
