import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup,ok} from './helpers.ts';
import {createNote} from '../../web/src/roadConnectivityNote.ts';
import {decodeSharedReports,decodeOwnShare} from '../../web/src/roadConnectivitySharingView.ts';
test('HTTP/PG: sharing is explicit, recipient-bound and revocable',async()=>{
  const t=await setup({roadConnectivityPolicy:{maxAgeMs:120000,maxNotesPerOrder:5,shareWithPerformer:true}});
  try{
    const c=await t.login('+79992220101','client');
    const a=await t.login('+79992220102','client');
    const b=await t.login('+79992220103','client');
    for(const p of [a,b]){
      await t.db.query("update users set roles='{master}' where id=$1",[p.id]);
      await t.db.query("insert into performer_profiles(user_id,kind,verification) values($1,'master','approved')",[p.id]);
    }
    const o=await t.db.one<{id:string}>(`insert into orders(client_id,created_by,service,status,performer_id)
      values($1,$1,'electric','accepted',$2) returning id`,[c.id,a.id]);
    assert.ok(o);
    const path='/api/orders/'+o.id+'/road-connectivity';
    const note=createNote({accountId:c.id,orderId:o.id},'weak',randomUUID(),t.clock.now().toISOString());
    ok(await t.api('POST',path,note,c.token));
    assert.deepEqual(ok(await t.api('GET',path+'/performer',undefined,a.token)),{reports:[]});
    const own=decodeOwnShare(ok(await t.api('GET',path+'/sharing',undefined,c.token)));
    assert.equal(own?.latest?.target,a.id);assert.equal(own?.latest?.canGrant,true);
    const share=path+'/sharing/'+note.id;
    assert.equal((await t.api('POST',share,{action:'grant',performerId:b.id},c.token)).status,409);
    assert.deepEqual(ok(await t.api('POST',share,{action:'grant',performerId:a.id},c.token)),{id:note.id,shared:true});
    const reports=decodeSharedReports(ok(await t.api('GET',path+'/performer',undefined,a.token)));
    assert.deepEqual(reports,[{observation:'weak',observedAt:note.observedAt,recordedAt:note.observedAt,source:'user_report'}]);
    assert.equal((await t.api('GET',path+'/performer',undefined,b.token)).status,403);
    await t.db.query('update orders set performer_id=$2 where id=$1',[o.id,b.id]);
    assert.deepEqual(ok(await t.api('GET',path+'/performer',undefined,b.token)),{reports:[]});
    assert.equal((await t.api('POST',share,{action:'grant',performerId:b.id},c.token)).status,409);
    await t.db.query('update orders set performer_id=$2 where id=$1',[o.id,a.id]);
    assert.deepEqual(ok(await t.api('GET',path+'/performer',undefined,a.token)),{reports:[]});
    assert.equal((await t.api('POST',share,{action:'grant',performerId:a.id},c.token)).status,409);
    assert.deepEqual(ok(await t.api('POST',share,{action:'revoke'},c.token)),{id:note.id,shared:false});
  }finally{await t.close();}
});
test('HTTP/PG: sharing routes remain absent unless separately opted in',async()=>{
  const t=await setup({roadConnectivityPolicy:{maxAgeMs:120000,maxNotesPerOrder:5}});
  try{
    const c=await t.login('+79992220104','client');
    assert.equal((await t.api('GET','/api/orders/'+randomUUID()+'/road-connectivity/sharing',undefined,c.token)).status,404);
  }finally{await t.close();}
});

test('HTTP/PG: a newer private report supersedes an older grant, including retries',async()=>{
  const t=await setup({roadConnectivityPolicy:{maxAgeMs:120000,maxNotesPerOrder:5,shareWithPerformer:true}});
  try{
    const c=await t.login('+79992220105','client');
    const p=await t.login('+79992220106','client');
    await t.db.query("update users set roles='{master}' where id=$1",[p.id]);
    await t.db.query("insert into performer_profiles(user_id,kind,verification) values($1,'master','approved')",[p.id]);
    const o=await t.db.one<{id:string}>(`insert into orders(client_id,created_by,service,status,performer_id)
      values($1,$1,'electric','accepted',$2) returning id`,[c.id,p.id]);
    assert.ok(o);
    const path='/api/orders/'+o.id+'/road-connectivity';
    const scope={accountId:c.id,orderId:o.id};
    const old=createNote(scope,'weak',randomUUID(),new Date(t.clock.now().getTime()-1000).toISOString());
    const newer=createNote(scope,'none',randomUUID(),t.clock.now().toISOString());
    const grant={action:'grant',performerId:p.id};
    ok(await t.api('POST',path,old,c.token));
    ok(await t.api('POST',path+'/sharing/'+old.id,grant,c.token));
    assert.deepEqual(ok(await t.api('POST',path+'/sharing/'+old.id,grant,c.token)),{id:old.id,shared:true});
    ok(await t.api('POST',path,newer,c.token));
    assert.deepEqual(ok(await t.api('GET',path+'/performer',undefined,p.token)),{reports:[]});
    assert.equal((await t.api('POST',path+'/sharing/'+old.id,grant,c.token)).status,409);
    assert.deepEqual(ok(await t.api('POST',path+'/sharing/'+old.id,{action:'revoke'},c.token)),{id:old.id,shared:false});
    ok(await t.api('POST',path+'/sharing/'+newer.id,grant,c.token));
    const reports=decodeSharedReports(ok(await t.api('GET',path+'/performer',undefined,p.token)));
    assert.equal(reports?.length,1);
    assert.equal(reports?.[0].observation,'none');
    await t.db.query("update users set admin_preview_until=now()-interval '1 minute' where id=$1",[c.id]);
    assert.deepEqual(ok(await t.api('GET',path+'/performer',undefined,p.token)),{reports:[]});
  }finally{await t.close();}
});
