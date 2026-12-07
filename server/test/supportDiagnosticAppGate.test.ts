import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';

const context={consent:true,screen:'orders',platform:'web',buildSha:'a'.repeat(40),
  capturedAt:'2026-11-30T04:00:00.000Z',category:'network'};
test('support diagnostics API is explicitly opt-in and does not change legacy tickets',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const user=await t.login('+79996675301');
    const ticket=ok(await t.api('POST','/api/support',{topic:'Не работает приложение',text:'Synthetic support report'},user.token));
    const url='/api/support/'+ticket.id+'/diagnostic';
    assert.equal((await t.api('GET',url,undefined,user.token)).status,404);
    assert.equal((await t.api('POST',url,context,user.token)).status,404);
    const thread=ok(await t.api('GET','/api/support/'+ticket.id,undefined,user.token));
    assert.equal(thread.messages.length,1);
    assert.equal(Object.hasOwn(thread,'diagnosticCapability'),false);
  }finally{await t.close();}
});

test('enabled support diagnostics API enforces authentication, owner isolation, consent and retry',{timeout:60000},async()=>{
  const t=await setup({supportDiagnosticsEnabled:true});
  try{
    const a=await t.login('+79996675302'),b=await t.login('+79996675303'),admin=await t.login('+79990000001');
    const ticket=ok(await t.api('POST','/api/support',{topic:'Не работает приложение',text:'Synthetic support report'},a.token));
    const url='/api/support/'+ticket.id+'/diagnostic';
    const threadUrl='/api/support/'+ticket.id;
    assert.deepEqual(ok(await t.api('GET',threadUrl,undefined,a.token)).diagnosticCapability,{read:true,attach:true});
    assert.deepEqual(ok(await t.api('GET',threadUrl,undefined,admin.token)).diagnosticCapability,{read:true,attach:false});
    assert.equal((await t.api('GET',threadUrl,undefined,b.token)).status,403);
    assert.equal((await t.api('GET',url)).status,401);
    assert.equal((await t.api('GET',url,undefined,b.token)).status,404);
    assert.equal((await t.api('POST',url,context,b.token)).status,404);
    assert.equal((await t.api('POST',url,context,admin.token)).status,404);
    assert.equal((await t.api('GET',url+'?extra=1',undefined,a.token)).status,400);
    assert.equal((await t.api('GET','/api/support/invalid/diagnostic',undefined,a.token)).status,404);
    const invalid=await t.api('POST',url,{...context,token:'private-marker'},a.token);
    assert.equal(invalid.status,400);
    assert.ok(!JSON.stringify(invalid.body).includes('private-marker'));
    assert.deepEqual(ok(await t.api('POST',url,{consent:false},a.token)),{attached:false,replayed:false});
    const results=await Promise.all([t.api('POST',url,context,a.token),t.api('POST',url,context,a.token)]);
    assert.equal(results.filter(x=>ok(x).replayed===false).length,1);
    assert.equal(results.filter(x=>ok(x).replayed===true).length,1);
    const stored=ok(await t.api('GET',url,undefined,a.token));
    assert.equal(stored.context.provenance,'user_reported');
    assert.deepEqual(ok(await t.api('GET',url,undefined,admin.token)),stored);
    assert.equal((await t.api('POST',url,{...context,category:'timeout'},a.token)).status,409);
    assert.equal(ok(await t.api('GET','/api/support/'+ticket.id,undefined,a.token)).diagnostic_context,undefined);
    assert.equal((await t.db.one<{n:number}>('select count(*)::int n from support_tickets where user_id=$1',[a.id]))?.n,1);
    await t.db.query("update users set roles=array['client']::text[] where id=$1",[admin.id]);
    assert.equal((await t.api('GET',url,undefined,admin.token)).status,404);
    const revoked=await t.api('GET',threadUrl,undefined,admin.token);
    if(revoked.status===200)assert.equal(Object.hasOwn(ok(revoked),'diagnosticCapability'),false);
    else assert.ok([401,403,404].includes(revoked.status));
    ok(await t.api('POST',threadUrl+'/close',undefined,a.token));
    assert.deepEqual(ok(await t.api('GET',threadUrl,undefined,a.token)).diagnosticCapability,{read:true,attach:false});
  }finally{await t.close();}
});
