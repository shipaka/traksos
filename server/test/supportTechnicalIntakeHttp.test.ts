import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup,ok} from './helpers.ts';

const path='/api/support/technical-report';
const report=()=>({reportKey:randomUUID(),text:'Synthetic connection problem'});
test('technical intake remains absent by default',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const a=await t.login('+79996675501');
    assert.equal((await t.api('POST',path,report(),a.token)).status,404);
    assert.equal(ok(await t.api('GET','/api/support',undefined,a.token)).length,0);
  }finally{await t.close();}
});
test('opt-in intake uses the existing support thread, staff inbox and attachment capability',{timeout:60000},async()=>{
  const t=await setup({supportDiagnosticsEnabled:true});
  try{
    const a=await t.login('+79996675502'),b=await t.login('+79996675503'),admin=await t.login('+79990000001');
    const input=report();
    assert.equal((await t.api('POST',path,input)).status,401);
    assert.equal((await t.api('POST',path+'?extra=1',input,a.token)).status,400);
    assert.equal((await t.api('POST',path,{...input,orderId:randomUUID()},a.token)).status,400);
    const rows=(await Promise.all([t.api('POST',path,input,a.token),t.api('POST',path,input,a.token)])).map(ok);
    assert.equal(rows[0].id,rows[1].id);
    assert.equal(rows.filter(x=>x.replayed).length,1);
    const id=rows[0].id;
    const thread=ok(await t.api('GET','/api/support/'+id,undefined,a.token));
    assert.equal(thread.topic,'Не работает приложение');
    assert.equal(thread.messages.length,1);
    assert.deepEqual(thread.diagnosticCapability,{read:true,attach:true});
    assert.equal((await t.api('GET','/api/support/'+id,undefined,b.token)).status,403);
    assert.equal((await t.db.one<{n:number}>(`select count(*)::int n from notifications where user_id=$1 and kind='support' and data->>'ticketId'=$2`,[admin.id,id]))?.n,1);
    assert.equal((await t.api('POST',path,{...input,text:'Different report'},a.token)).status,409);
    ok(await t.api('POST','/api/support/'+id+'/close',{},a.token));
    assert.deepEqual(ok(await t.api('POST',path,input,a.token)),{id,replayed:true});
    assert.equal(ok(await t.api('GET','/api/support',undefined,a.token)).length,1);
  }finally{await t.close();}
});
