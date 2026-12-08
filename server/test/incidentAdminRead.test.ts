import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup} from './helpers.ts';
import type {AuthUser} from '../src/http/router.ts';
import {IncidentOperationJournal} from '../src/services/incidentOperationJournal.ts';
import {IncidentAdminRead} from '../src/services/incidentAdminRead.ts';

const start=Date.parse('2026-11-29T12:00:00Z');
const fixture=(component:'orders'|'sms'='orders')=>({correlationId:randomUUID(),eventId:randomUUID(),
  component,operationKind:'other' as const,startedMs:start,deadlineMs:start+1000});
test('admin read separates open incidents, past incidents and ordinary operations', {timeout:60000},async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001');
    const actor=(await t.db.one<AuthUser>('select * from users where id=$1',[admin.id]))!;
    const j=new IncidentOperationJournal(t.db),read=new IncidentAdminRead(t.db);
    const normal=fixture(),failed=fixture('sms'),recovered=fixture();
    for(const p of [normal,failed,recovered])await j.start(p);
    await j.observe({correlationId:normal.correlationId,eventId:randomUUID(),atMs:start+1,outcome:'succeeded'});
    await j.observe({correlationId:failed.correlationId,eventId:randomUUID(),atMs:start+2,outcome:'failed'});
    await j.sweepExpired(start+1000);
    await j.observe({correlationId:recovered.correlationId,eventId:randomUUID(),atMs:start+1001,outcome:'succeeded'});
    const open=await read.list(actor,{scope:'open'});
    assert.deepEqual(open.items.map(x=>x.correlationId),[failed.correlationId]);
    assert.equal(open.matchingCount,1);
    const history=await read.list(actor,{scope:'history',limit:1});
    assert.equal(history.items[0].correlationId,recovered.correlationId);
    assert.equal(history.truncated,true);
    assert.equal(history.matchingCount,2);
    assert.equal(history.coverage,'registered_operations_only');
    const sms=await read.list(actor,{scope:'history',component:'sms'});
    assert.deepEqual(sms.items.map(x=>x.correlationId),[failed.correlationId]);
    assert.equal(sms.matchingCount,1);
    const absent=await read.list(actor,{scope:'history',correlationId:normal.correlationId});
    assert.equal(absent.items.length,0);assert.equal(absent.matchingCount,0);
    const detail=await read.detail(actor,recovered.correlationId,2);
    assert.deepEqual(detail.events.map(e=>e.kind),['confirmed_success','deadline_elapsed']);
    assert.equal(detail.truncated,true);
    assert.equal(detail.operation.outcome,'succeeded');
    await assert.rejects(read.detail(actor,normal.correlationId),{status:404});
  }finally{await t.close();}
});

test('admin reads enforce current role, preview expiry and filter bounds', {timeout:60000},async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001'),client=await t.login('+79991112233');
    const actor=(await t.db.one<AuthUser>('select * from users where id=$1',[admin.id]))!;
    const outsider=(await t.db.one<AuthUser>('select * from users where id=$1',[client.id]))!;
    const read=new IncidentAdminRead(t.db);
    assert.equal((await read.list(actor,{scope:'open'})).items.length,0);
    await assert.rejects(read.list(outsider,{scope:'open'}),{status:403});
    await assert.rejects(read.detail(outsider,randomUUID()),{status:403});
    await assert.rejects(read.list(actor,{scope:'open',limit:201}),{status:400});
    await assert.rejects(read.list(actor,{scope:'history',correlationId:'not-a-uuid'}),{status:400});
    await t.db.query("update users set roles=array['moderator']::text[] where id=$1",[actor.id]);
    await assert.rejects(read.list(actor,{scope:'open'}),{status:403});
    await t.db.query("update users set roles=array['admin']::text[],admin_preview_until=now()-interval '1 minute' where id=$1",[actor.id]);
    await assert.rejects(read.detail(actor,randomUUID()),{status:403});
  }finally{await t.close();}
});
