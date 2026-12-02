import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup,ok} from './helpers.ts';
import {createNote,confirmsNote} from '../../web/src/roadConnectivityNote.ts';
test('HTTP/PG road note feature absent by default',async()=>{
  const t=await setup();
  try{
    const c=await t.login('+79992220091','client');
    const o=await t.db.one<{id:string}>("insert into orders(client_id,created_by,service) values($1,$1,'tow') returning id",[c.id]);
    assert.ok(o);
    const detail=ok(await t.api('GET','/api/orders/'+o.id,undefined,c.token));
    assert.equal(detail.roadConnectivityAvailable,false);
    assert.equal(detail.roadConnectivitySharingAvailable,false);
    assert.equal((await t.api('GET','/api/orders/'+o.id+'/road-connectivity/capability',undefined,c.token)).status,404);
    assert.equal((await t.api('GET','/api/orders/'+o.id+'/road-connectivity/performer',undefined,c.token)).status,404);
  }finally{await t.close();}
});
test('HTTP/PG enabled routes recover exact receipt after closure without new write',async()=>{
  const t=await setup({roadConnectivityPolicy:{maxAgeMs:60000,maxNotesPerOrder:3}});
  try{
    const c=await t.login('+79992220092','client');
    const other=await t.login('+79992220093','client');
    const o=await t.db.one<{id:string}>("insert into orders(client_id,created_by,service) values($1,$1,'tow') returning id",[c.id]);
    assert.ok(o);
    const detail=ok(await t.api('GET','/api/orders/'+o.id,undefined,c.token));
    assert.equal(detail.roadConnectivityAvailable,true);
    assert.equal(detail.roadConnectivitySharingAvailable,false);
    const path='/api/orders/'+o.id+'/road-connectivity';
    assert.equal((await t.api('GET',path+'/sharing',undefined,c.token)).status,404);
    const note=createNote({accountId:c.id,orderId:o.id},'none',randomUUID(),t.clock.now().toISOString());
    assert.deepEqual(ok(await t.api('GET',path+'/receipt/'+note.id,undefined,c.token)),{status:'not_recorded'});
    const ack=ok(await t.api('POST',path,note,c.token));
    assert.equal(confirmsNote(ack,note),true);
    await t.db.query("update orders set status='completed' where id=$1",[o.id]);
    t.clock.advance(90);
    assert.equal(ok(await t.api('GET',path+'/capability',undefined,c.token)).enabled,false);
    assert.deepEqual(ok(await t.api('GET',path+'/receipt/'+note.id,undefined,c.token)),ack);
    assert.equal((await t.api('GET',path+'/receipt/'+note.id,undefined,other.token)).status,403);
  }finally{await t.close();}
});

test('HTTP/PG road sharing availability is separate from note policy',async()=>{
  const t=await setup({roadConnectivityPolicy:{maxAgeMs:60000,maxNotesPerOrder:3,shareWithPerformer:true}});
  try{
    const c=await t.login('+79992220094','client');
    const o=await t.db.one<{id:string}>("insert into orders(client_id,created_by,service) values($1,$1,'tow') returning id",[c.id]);
    assert.ok(o);
    const detail=ok(await t.api('GET','/api/orders/'+o.id,undefined,c.token));
    assert.equal(detail.roadConnectivityAvailable,true);
    assert.equal(detail.roadConnectivitySharingAvailable,true);
  }finally{await t.close();}
});
