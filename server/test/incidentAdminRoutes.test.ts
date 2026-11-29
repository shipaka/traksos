import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup,ok} from './helpers.ts';
import {IncidentOperationJournal} from '../src/services/incidentOperationJournal.ts';

const path='/api/admin/diagnostics/operations';
const at=Date.parse('2026-11-29T12:00:00Z');
test('admin incident HTTP endpoints read actual journal and reject other roles', {timeout:60000},async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001'),client=await t.login('+79991112233');
    const j=new IncidentOperationJournal(t.db);
    const id=randomUUID(),normal=randomUUID();
    for(const correlationId of [id,normal])await j.start({correlationId,eventId:randomUUID(),
      component:'orders',operationKind:'other',startedMs:at,deadlineMs:at+1000});
    await j.observe({correlationId:id,eventId:randomUUID(),atMs:at+1,outcome:'failed'});
    await j.observe({correlationId:normal,eventId:randomUUID(),atMs:at+1,outcome:'succeeded'});
    assert.equal((await t.api('GET',path)).status,401);
    assert.equal((await t.api('GET',path,undefined,client.token)).status,403);
    assert.equal((await t.api('GET',path+'/'+id,undefined,client.token)).status,403);
    const list=ok(await t.api('GET',path+'?scope=open&component=orders&limit=1',undefined,admin.token));
    assert.deepEqual(list.items.map((x:{correlationId:string})=>x.correlationId),[id]);
    assert.equal(list.coverage,'registered_operations_only');
    assert.equal(list.truncated,false);
    const detail=ok(await t.api('GET',path+'/'+id.toUpperCase()+'?limit=1',undefined,admin.token));
    assert.equal(detail.operation.correlationId,id);
    assert.equal(detail.events[0].kind,'confirmed_failure');
    assert.equal(detail.truncated,true);
    assert.equal((await t.api('GET',path+'/'+normal,undefined,admin.token)).status,404);
    assert.equal((await t.api('GET',path+'/'+randomUUID(),undefined,admin.token)).status,404);
    // Existing HTTP event endpoint remains separate and available.
    assert.equal((await t.api('GET','/api/admin/diagnostics',undefined,admin.token)).status,200);
    await t.db.query("update users set roles=array['moderator']::text[] where id=$1",[admin.id]);
    assert.ok([401,403].includes((await t.api('GET',path,undefined,admin.token)).status));
  }finally{await t.close();}
});

test('incident API rejects malformed, unknown and repeated parameters', {timeout:60000},async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001');
    for(const suffix of ['?scope=all','?limit=0','?limit=201','?limit=1.5','?limit=1&limit=2',
      '?component=unknown','?correlationId=not-a-uuid','?actorId=spoof','?__proto__=x',
      '/bad-id','/'+randomUUID()+'?scope=open','/'+randomUUID()+'?limit=01']){
      assert.equal((await t.api('GET',path+suffix,undefined,admin.token)).status,400,suffix);
    }
    const res=ok(await t.api('GET',path,undefined,admin.token));
    assert.deepEqual(res.items,[]);
    assert.equal(res.scope,'open');
  }finally{await t.close();}
});
