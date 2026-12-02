import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup,ok} from './helpers.ts';
import {createNote,confirmsNote} from '../../web/src/roadConnectivityNote.ts';

const policy={maxAgeMs:120000,maxNotesPerOrder:10,shareWithPerformer:true};

test('HTTP/PG: first assignment allows private report; reassignment cannot disclose older private report',async()=>{
  const t=await setup({roadConnectivityPolicy:policy});
  try{
    const c=await t.login('+79992220121','client');
    const p=await t.login('+79992220122','client');
    await t.db.query("update users set roles='{master}' where id=$1",[p.id]);
    await t.db.query("insert into performer_profiles(user_id,kind,verification) values($1,'master','approved')",[p.id]);
    const o=await t.db.one<{id:string}>(`insert into orders(client_id,created_by,service,status)
      values($1,$1,'electric','searching') returning id`,[c.id]);
    assert.ok(o);
    const path='/api/orders/'+o.id+'/road-connectivity';
    const scope={accountId:c.id,orderId:o.id};
    const grant={action:'grant',performerId:p.id};
    const old=createNote(scope,'weak',randomUUID(),new Date(t.clock.now().getTime()-1000).toISOString());
    const ack=ok(await t.api('POST',path,old,c.token));
    await t.db.query("update orders set performer_id=$2,status='accepted' where id=$1",[o.id,p.id]);
    assert.equal(ok(await t.api('GET',path+'/sharing',undefined,c.token)).latest.canGrant,true);
    await t.db.query('update orders set performer_id=null where id=$1',[o.id]);
    await t.db.query('update orders set performer_id=$2 where id=$1',[o.id,p.id]);
    assert.equal(ok(await t.api('GET',path+'/sharing',undefined,c.token)).latest.canGrant,false);
    assert.equal((await t.api('POST',path+'/sharing/'+old.id,grant,c.token)).status,409);
    assert.deepEqual(ok(await t.api('POST',path,old,c.token)),ack);
    const fresh=createNote(scope,'none',randomUUID(),t.clock.now().toISOString());
    ok(await t.api('POST',path,fresh,c.token));
    assert.equal(ok(await t.api('POST',path+'/sharing/'+fresh.id,grant,c.token)).shared,true);
  }finally{await t.close();}
});

test('HTTP/PG: private driver observation cannot be shared after reassignment back; owner transfer fences new records',async()=>{
  const t=await setup({roadConnectivityPolicy:policy});
  try{
    const c=await t.login('+79992220123','client');
    const d=await t.login('+79992220124','client');
    const other=await t.login('+79992220125','client');
    const p=await t.login('+79992220126','client');
    await t.db.query("update users set roles='{driver}',owner_id=$2 where id=$1",[d.id,c.id]);
    await t.db.query("update users set roles='{master}' where id=$1",[p.id]);
    await t.db.query("insert into performer_profiles(user_id,kind,verification) values($1,'master','approved')",[p.id]);
    const v=await t.db.one<{id:string}>("insert into vehicles(owner_id,driver_id,brand) values($1,$2,'TEST') returning id",[c.id,d.id]);
    assert.ok(v);
    const o=await t.db.one<{id:string}>(`insert into orders(client_id,created_by,vehicle_id,service,status,performer_id)
      values($1,$2,$3,'electric','accepted',$4) returning id`,[c.id,d.id,v.id,p.id]);
    assert.ok(o);
    const path='/api/orders/'+o.id+'/road-connectivity';
    const note=createNote({accountId:d.id,orderId:o.id},'weak',randomUUID(),t.clock.now().toISOString());
    ok(await t.api('POST',path,note,d.token));
    await t.db.query('update vehicles set driver_id=null where id=$1',[v.id]);
    await t.db.query('update vehicles set driver_id=$2 where id=$1',[v.id,d.id]);
    assert.equal(ok(await t.api('GET',path+'/sharing',undefined,d.token)).latest.canGrant,false);
    assert.equal((await t.api('POST',path+'/sharing/'+note.id,{action:'grant',performerId:p.id},d.token)).status,409);
    assert.equal(confirmsNote(ok(await t.api('POST',path,note,d.token)),note),true);
    const ownerNote=createNote({accountId:c.id,orderId:o.id},'none',randomUUID(),t.clock.now().toISOString());
    const receipt=ok(await t.api('POST',path,ownerNote,c.token));
    await t.db.query('update vehicles set owner_id=$2,driver_id=null where id=$1',[v.id,other.id]);
    assert.equal((await t.api('POST',path,{...ownerNote,id:randomUUID()},c.token)).status,409);
    assert.deepEqual(ok(await t.api('POST',path,ownerNote,c.token)),receipt);
    assert.equal(ok(await t.api('GET',path+'/sharing',undefined,c.token)).latest.canGrant,false);
  }finally{await t.close();}
});
