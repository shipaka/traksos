import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setup } from './helpers.ts';
import { Router } from '../src/http/router.ts';
import { RoadConnectivityNotes } from '../src/services/roadConnectivityNotes.ts';
import { registerRoadConnectivityRoutes } from '../src/http/roadConnectivityRoutes.ts';
import { sha256 } from '../src/util.ts';
import { createNote, confirmsNote } from '../../web/src/roadConnectivityNote.ts';

const policy={maxAgeMs:60_000,maxNotesPerOrder:2}; // synthetic test policy only
const errorCode=(code:string)=>(err:unknown)=>!!err&&typeof err==='object'&&'code' in err&&err.code===code;

test('PG: exact receipt, concurrent replay, quota, terminal replay and session revocation',async()=>{
  const t=await setup();
  try {
    assert.equal(t.db.driver,'pg');
    const owner=await t.login('+79992220081','client');
    const outsider=await t.login('+79992220082','client');
    const order=await t.db.one<{id:string}>(`insert into orders(client_id,created_by,service,is_sos)
      values($1,$1,'electric',true) returning id`,[owner.id]);
    assert.ok(order);
    const scope={accountId:owner.id,orderId:order.id};
    const note=createNote(scope,'weak',randomUUID(),t.clock.now().toISOString());
    const service=new RoadConnectivityNotes(t.db,policy,t.clock.now);
    const session=sha256(owner.token);
    assert.deepEqual(await service.capability(owner.id,order.id,session),{enabled:true,maxAgeMs:60_000});
    const [a,b]=await Promise.all([service.record(owner.id,order.id,session,note),
      service.record(owner.id,order.id,session,note)]);
    assert.deepEqual(a,b);assert.equal(confirmsNote(a,note),true);
    await assert.rejects(service.record(owner.id,order.id,session,{...note,observation:'none'}),errorCode('road_note_id_conflict'));
    await assert.rejects(service.record(outsider.id,order.id,sha256(outsider.token),
      {...note,accountId:outsider.id}),errorCode('forbidden'));
    const second=createNote(scope,'restored',randomUUID(),t.clock.now().toISOString());
    await service.record(owner.id,order.id,session,second);
    await assert.rejects(service.record(owner.id,order.id,session,{...note,id:randomUUID()}),errorCode('road_note_limit'));
    assert.equal((await t.db.one<{n:number}>('select count(*)::int as n from road_connectivity_notes where order_id=$1',[order.id]))?.n,2);
    t.clock.advance(90);
    await t.db.query("update orders set status='completed' where id=$1",[order.id]);
    assert.deepEqual(await service.record(owner.id,order.id,session,note),a);
    await assert.rejects(service.record(owner.id,order.id,session,{...note,id:randomUUID()}),errorCode('road_note_order_closed'));
    await t.db.query('delete from sessions where token_hash=$1',[session]);
    await assert.rejects(service.record(owner.id,order.id,session,note),errorCode('unauthorized'));
  }finally{await t.close();}
});

test('PG: driver loses access after unassignment; registrar defaults off',async()=>{
  const t=await setup();
  try{
    const owner=await t.login('+79992220083','client');
    const driver=await t.login('+79992220084','client');
    await t.db.query("update users set roles='{driver}',owner_id=$2 where id=$1",[driver.id,owner.id]);
    const vehicle=await t.db.one<{id:string}>('insert into vehicles(owner_id,driver_id,brand) values($1,$2,$3) returning id',[owner.id,driver.id,'TEST']);
    assert.ok(vehicle);
    const order=await t.db.one<{id:string}>(`insert into orders(client_id,created_by,vehicle_id,service)
      values($1,$2,$3,'tow') returning id`,[owner.id,driver.id,vehicle.id]);
    assert.ok(order);
    const router=new Router();
    assert.equal(registerRoadConnectivityRoutes(router,t.db),false);
    assert.equal(router.match('POST','/api/orders/'+order.id+'/road-connectivity'),null);
    assert.equal(registerRoadConnectivityRoutes(router,t.db,policy,t.clock.now),true);
    assert.ok(router.match('POST','/api/orders/'+order.id+'/road-connectivity'));
    const service=new RoadConnectivityNotes(t.db,policy,t.clock.now);
    const note=createNote({accountId:driver.id,orderId:order.id},'none',randomUUID(),t.clock.now().toISOString());
    const session=sha256(driver.token);
    await assert.rejects(service.record(driver.id,order.id,session,{...note,observedAt:'2020-01-01T00:00:00.000Z'}),errorCode('road_note_stale'));
    assert.equal(confirmsNote(await service.record(driver.id,order.id,session,note),note),true);
    await t.db.query('update vehicles set driver_id=null where id=$1',[vehicle.id]);
    await assert.rejects(service.record(driver.id,order.id,session,note),errorCode('forbidden'));
    await assert.rejects(service.capability(driver.id,order.id,session),errorCode('forbidden'));
  }finally{await t.close();}
});
