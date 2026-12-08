import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup,ok} from './helpers.ts';
import {IncidentOperationJournal} from '../src/services/incidentOperationJournal.ts';

const path='/api/admin/operation-incidents';
const start=Date.parse('2026-11-29T12:00:00Z');
const fixture=(component:'orders'|'sms'|'payments')=>({
  correlationId:randomUUID(),eventId:randomUUID(),component,
  operationKind:component==='payments'?'financial' as const:'other' as const,
  startedMs:start,deadlineMs:start+1000,
});

test('incident HTTP list and detail expose only registered incident history', {timeout:60000},async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001');
    const j=new IncidentOperationJournal(t.db);
    const normal=fixture('orders'),recovered=fixture('orders'),sms=fixture('sms'),payment=fixture('payments');
    for(const p of [normal,recovered,sms,payment])await j.start(p);
    await j.observe({correlationId:normal.correlationId,eventId:randomUUID(),atMs:start+1,outcome:'succeeded'});
    await j.observe({correlationId:sms.correlationId,eventId:randomUUID(),atMs:start+2,outcome:'failed'});
    await j.sweepExpired(start+1000);
    await j.observe({correlationId:recovered.correlationId,eventId:randomUUID(),atMs:start+1001,outcome:'succeeded'});
    const get=(suffix='')=>t.api('GET',path+suffix,undefined,admin.token);
    const open=ok(await get());
    assert.equal(open.scope,'open');
    assert.equal(open.matchingCount,2);
    assert.equal(open.coverage,'registered_operations_only');
    assert.deepEqual(open.monitor,{state:'not_configured',inFlight:false,last:null});
    assert.deepEqual(open.items.map((x:any)=>x.correlationId),[payment.correlationId,sms.correlationId]);
    assert.equal(open.items[0].outcome,'unknown');
    assert.equal(open.items[0].disposition,'reconcile');
    const history=ok(await get('?scope=history&limit=1'));
    assert.equal(history.items[0].correlationId,recovered.correlationId);
    assert.equal(history.truncated,true);
    assert.equal(history.matchingCount,3);
    assert.deepEqual(ok(await get('?scope=history&component=sms')).items.map((x:any)=>x.correlationId),[sms.correlationId]);
    const absent=ok(await get('?scope=history&correlationId='+normal.correlationId));
    assert.equal(absent.items.length,0);assert.equal(absent.matchingCount,0);
    assert.equal(ok(await get('?scope=history&correlationId='+recovered.correlationId)).items.length,1);
    const detail=ok(await get('/'+recovered.correlationId+'?limit=2'));
    assert.equal(detail.operation.outcome,'succeeded');
    assert.deepEqual(detail.events.map((e:any)=>e.kind),['confirmed_success','deadline_elapsed']);
    assert.equal(detail.truncated,true);
    assert.deepEqual(Object.keys(detail.events[0]).sort(),['eventId','kind','occurredAt','reason']);
    assert.equal((await get('/'+normal.correlationId)).status,404);
    assert.equal((await get('/'+randomUUID())).status,404);
    const raw=await fetch(t.base+path,{headers:{authorization:'Bearer '+admin.token}});
    assert.equal(raw.headers.get('cache-control'),'no-store');
    await raw.json();
    assert.equal((await t.api('POST',path,{correlationId:payment.correlationId},admin.token)).status,404);
    assert.equal((await t.api('POST',path+'/'+payment.correlationId,{},admin.token)).status,404);
    const after=ok(await get('/'+payment.correlationId));
    assert.equal(after.operation.disposition,'reconcile');
    assert.equal(after.events.length,2);
  }finally{await t.close();}
});

test('incident HTTP rejects ambiguous filters, non-admins and revoked admin access', {timeout:60000},async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001'),client=await t.login('+79991112233','client');
    const id=randomUUID();
    const get=(suffix:string,token?:string)=>t.api('GET',path+suffix,undefined,token);
    assert.equal((await get('')).status,401);
    assert.equal((await get('',client.token)).status,403);
    assert.equal((await get('/'+id,client.token)).status,403);
    for(const query of ['?limit=0','?limit=201','?limit=1&limit=2','?limit=01','?limit=1.5','?limit=',
      '?scope=all','?scope=open&scope=history','?component=bogus','?component=','?correlationId=','?correlationId=bad',
      '?actorId='+client.id,'?component=orders&component=sms','/bad','/'+id+'?scope=history','/'+id+'?limit=1&limit=2']){
      assert.equal((await get(query,admin.token)).status,400,query);
    }
    // A valid client session has no admin permission; a non-allowlisted
    // staff identity or expired preview is rejected earlier by authenticateHash.
    await t.db.query("update users set roles=array['client']::text[] where id=$1",[admin.id]);
    assert.equal((await get('',admin.token)).status,403);
    assert.equal((await get('/'+id,admin.token)).status,403);
    await t.db.query("update users set roles=array['moderator']::text[] where id=$1",[admin.id]);
    assert.equal((await get('',admin.token)).status,401);
    assert.equal((await get('/'+id,admin.token)).status,401);
    await t.db.query("update users set roles=array['admin']::text[],admin_preview_until=now()-interval '1 minute' where id=$1",[admin.id]);
    assert.equal((await get('',admin.token)).status,401);
    assert.equal((await get('/'+id,admin.token)).status,401);
  }finally{await t.close();}
});
