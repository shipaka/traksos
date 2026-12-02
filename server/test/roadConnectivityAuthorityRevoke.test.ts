import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup,ok} from './helpers.ts';
import {createNote} from '../../web/src/roadConnectivityNote.ts';

const policy={maxAgeMs:120000,maxNotesPerOrder:10,shareWithPerformer:true};

test('HTTP/PG: restored driver assignment cannot restore an old share',async()=>{
  const t=await setup({roadConnectivityPolicy:policy});
  try{
    const owner=await t.login('+79992220111','client');
    const driver=await t.login('+79992220112','client');
    const p=await t.login('+79992220113','client');
    await t.db.query("update users set roles='{driver}',owner_id=$2 where id=$1",[driver.id,owner.id]);
    await t.db.query("update users set roles='{master}' where id=$1",[p.id]);
    await t.db.query("insert into performer_profiles(user_id,kind,verification) values($1,'master','approved')",[p.id]);
    const v=await t.db.one<{id:string}>("insert into vehicles(owner_id,driver_id,brand) values($1,$2,'TEST') returning id",[owner.id,driver.id]);
    assert.ok(v);
    const o=await t.db.one<{id:string}>(`insert into orders(client_id,created_by,vehicle_id,service,status,performer_id)
      values($1,$2,$3,'electric','accepted',$4) returning id`,[owner.id,driver.id,v.id,p.id]);
    assert.ok(o);
    const path='/api/orders/'+o.id+'/road-connectivity';
    const note=createNote({accountId:driver.id,orderId:o.id},'weak',randomUUID(),t.clock.now().toISOString());
    const ownerNote=createNote({accountId:owner.id,orderId:o.id},'none',randomUUID(),t.clock.now().toISOString());
    const grant={action:'grant',performerId:p.id};
    ok(await t.api('POST',path,note,driver.token));
    ok(await t.api('POST',path,ownerNote,owner.token));
    ok(await t.api('POST',path+'/sharing/'+note.id,grant,driver.token));
    ok(await t.api('POST',path+'/sharing/'+ownerNote.id,grant,owner.token));
    assert.equal(ok(await t.api('GET',path+'/performer',undefined,p.token)).reports.length,2);
    await t.db.query('update vehicles set driver_id=null where id=$1',[v.id]);
    await t.db.query('update vehicles set driver_id=$2 where id=$1',[v.id,driver.id]);
    const reports=ok(await t.api('GET',path+'/performer',undefined,p.token)).reports;
    assert.equal(reports.length,1);
    assert.equal(reports[0].observation,'none');
    assert.equal((await t.api('POST',path+'/sharing/'+note.id,grant,driver.token)).status,409);
    assert.equal(ok(await t.api('POST',path+'/sharing/'+ownerNote.id,grant,owner.token)).shared,true);
  }finally{await t.close();}
});

test('HTTP/PG: recipient role and profile changes and order closure revoke grants permanently',async()=>{
  const t=await setup({roadConnectivityPolicy:policy});
  try{
    const c=await t.login('+79992220114','client');
    const p=await t.login('+79992220115','client');
    await t.db.query("update users set roles='{master}' where id=$1",[p.id]);
    await t.db.query("insert into performer_profiles(user_id,kind,verification) values($1,'master','approved')",[p.id]);
    const o=await t.db.one<{id:string}>(`insert into orders(client_id,created_by,service,status,performer_id)
      values($1,$1,'electric','accepted',$2) returning id`,[c.id,p.id]);
    assert.ok(o);
    const path='/api/orders/'+o.id+'/road-connectivity';
    const grant={action:'grant',performerId:p.id};
    const scope={accountId:c.id,orderId:o.id};
    // Distinct increasing observation times, no dependence on UUID sort order.
    let seq=3;
    const mutations=[
      async()=>{
        await t.db.query("update users set roles='{client}' where id=$1",[p.id]);
        await t.db.query("update users set roles='{master}' where id=$1",[p.id]);
      },
      async()=>{
        await t.db.query("update performer_profiles set verification='pending' where user_id=$1",[p.id]);
        await t.db.query("update performer_profiles set verification='approved' where user_id=$1",[p.id]);
      },
      async()=>{
        await t.db.query("update orders set status='completed' where id=$1",[o.id]);
        await t.db.query("update orders set status='accepted' where id=$1",[o.id]);
      },
      async()=>{
        await t.db.query("update users set roles='{client,moderator}' where id=$1",[c.id]);
        await t.db.query("update users set roles='{client}' where id=$1",[c.id]);
      },
    ];
    for(const mutate of mutations){
      const note=createNote(scope,'weak',randomUUID(),new Date(t.clock.now().getTime()-seq--*1000).toISOString());
      ok(await t.api('POST',path,note,c.token));
      ok(await t.api('POST',path+'/sharing/'+note.id,grant,c.token));
      assert.equal(ok(await t.api('GET',path+'/performer',undefined,p.token)).reports.length,1);
      await mutate();
      assert.deepEqual(ok(await t.api('GET',path+'/performer',undefined,p.token)),{reports:[]});
      assert.equal((await t.api('POST',path+'/sharing/'+note.id,grant,c.token)).status,409);
      const row=await t.db.one<{revoked_at:unknown}>('select revoked_at from road_connectivity_sharing where order_id=$1 and account_id=$2 and request_id=$3',[o.id,c.id,note.id]);
      assert.ok(row?.revoked_at);
    }
  }finally{await t.close();}
});
