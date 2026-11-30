import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
import {SupportDiagnosticAttachment} from '../src/services/supportDiagnosticAttachment.ts';
import type {AuthUser} from '../src/http/router.ts';
import type {HttpError} from '../src/http/router.ts';

const metadata={consent:true,screen:'orders',platform:'web',buildSha:'a'.repeat(40),
  capturedAt:'2026-11-30T04:00:00.000Z',category:'network'};
const status=(expected:number)=>(e:unknown)=>(e as HttpError)?.status===expected;

test('existing ticket attachment: live ACL, consent, exact retry and closed history',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const a=await t.login('+79996675201'),b=await t.login('+79996675202');
    const admin=await t.login('+79990000001');
    const actor=async(id:string)=>(await t.db.one<AuthUser>(
      'select id,phone,name,roles,status,owner_id from users where id=$1',[id]))!;
    const owner=await actor(a.id),other=await actor(b.id),staff=await actor(admin.id);
    const ticket=ok(await t.api('POST','/api/support',{topic:'Не работает приложение',text:'Synthetic support report'},a.token));
    const id=ticket.id as string,service=new SupportDiagnosticAttachment(t.db);
    assert.deepEqual(await service.attach(owner,id,{consent:false}),{attached:false,replayed:false});
    assert.deepEqual(await service.read(owner,id),{context:null,attachedAt:null});
    await assert.rejects(()=>service.attach(other,id,metadata),status(404));
    await assert.rejects(()=>service.attach(staff,id,metadata),status(404));
    await assert.rejects(()=>service.attach(owner,id,{...metadata,token:'private-marker'}),status(400));
    const results=await Promise.all([service.attach(owner,id,metadata),service.attach(owner,id,metadata)]);
    assert.equal(results.filter(x=>x.attached&&!x.replayed).length,1);
    assert.equal(results.filter(x=>x.replayed).length,1);
    const stored=await service.read(owner,id);
    assert.equal(stored.context?.provenance,'user_reported');
    assert.equal(stored.context?.screen,'orders');
    assert.ok(stored.attachedAt);
    assert.deepEqual(await service.read(staff,id),stored);
    await assert.rejects(()=>service.read(other,id),status(404));
    await assert.rejects(()=>service.attach(owner,id,{...metadata,category:'timeout'}),status(409));
    await t.db.query("update users set roles=array['client']::text[] where id=$1",[staff.id]);
    await assert.rejects(()=>service.read(staff,id),status(404));
    ok(await t.api('POST','/api/support/'+id+'/close',{},a.token));
    assert.deepEqual(await service.attach(owner,id,metadata),{attached:true,replayed:true});
    assert.deepEqual(await service.read(owner,id),stored);
    const closed=ok(await t.api('GET','/api/support/'+id,undefined,a.token));
    assert.equal(closed.status,'closed');
    assert.equal(closed.messages.length,2);
    assert.equal(closed.diagnostic_context,undefined);
    assert.equal((await t.db.one<{n:number}>('select count(*)::int n from support_tickets where user_id=$1',[a.id]))?.n,1);
    await t.db.query('update users set delete_requested_at=now() where id=$1',[a.id]);
    await assert.rejects(()=>service.read(owner,id),status(403));
    await assert.rejects(()=>service.attach(owner,id,metadata),status(403));
  }finally{await t.close();}
});
