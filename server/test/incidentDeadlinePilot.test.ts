import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createIncidentDeadlinePilot} from '../src/services/incidentDeadlinePilot.ts';
import {IncidentOperationJournal} from '../src/services/incidentOperationJournal.ts';
import {ShutdownWork} from '../src/http/shutdownWork.ts';
import {setup} from './helpers.ts';

const policy={sandbox:true,driver:'pg',enabled:true};
test('deadline pilot is explicitly sandbox PG only and never starts on construction',async()=>{
  let calls=0;
  const journal={async sweepExpired(){calls++;return 0;}};
  for(const patch of [{sandbox:false},{driver:'mini'},{enabled:false}])
    assert.equal(createIncidentDeadlinePilot({...policy,...patch},journal),null);
  const pilot=createIncidentDeadlinePilot(policy,journal,()=>1000)!;
  assert.deepEqual(pilot.status(),{state:'sandbox_pilot',inFlight:false,last:null});
  assert.equal(calls,0);
  assert.equal((await pilot.tick())?.state,'short_batch');
  assert.equal(calls,1);
});
test('pilot skips overlapping ticks and shutdown admission waits for real sweep',async()=>{
  let release!:(n:number)=>void,calls=0;
  const deferred=new Promise<number>(resolve=>{release=resolve;});
  const pilot=createIncidentDeadlinePilot(policy,{sweepExpired(){calls++;return deferred;}},()=>1000)!;
  const work=new ShutdownWork();
  const first=work.run(pilot.tick)!;
  await Promise.resolve();await Promise.resolve();
  assert.equal(calls,1);
  assert.equal(pilot.status().inFlight,true);
  assert.equal(await work.run(pilot.tick),null);
  work.stopAdmission();
  assert.equal(work.run(pilot.tick),null);
  assert.deepEqual(await work.drain(0),{drained:false,pending:1});
  release(0);await first;
  assert.deepEqual(await work.drain(1000),{drained:true,pending:0});
  assert.equal(pilot.status().inFlight,false);
  assert.equal(calls,1);
});
test('failed pilot cycle reports acknowledged progress without provider exception details',async()=>{
  let calls=0;
  const pilot=createIncidentDeadlinePilot(policy,{async sweepExpired(){if(++calls===1)return 100;throw Error('private fixture');}},()=>1000)!;
  assert.deepEqual(await pilot.tick(),{state:'failed',processed:100,completedBatches:1,observedAtMs:1000});
  assert.ok(!JSON.stringify(pilot.status()).includes('private fixture'));
});
test('real PG deadline pilot records unknown financial outcome once and leaves ordinary pending work alone',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const j=new IncidentOperationJournal(t.db),at=Date.parse('2026-11-29T12:00:00Z');
    const payment=randomUUID(),order=randomUUID();
    await j.start({correlationId:payment,eventId:randomUUID(),component:'payments',operationKind:'financial',startedMs:at,deadlineMs:at+100});
    await j.start({correlationId:order,eventId:randomUUID(),component:'orders',operationKind:'other',startedMs:at,deadlineMs:at+1000});
    const p=createIncidentDeadlinePilot({...policy,driver:t.db.driver},j,()=>at+100)!;
    assert.equal((await p.tick())?.processed,1);
    assert.equal((await p.tick())?.processed,0);
    const financial=await t.db.one<{outcome:string;disposition:string}>('select outcome,disposition from incident_operations where correlation_id=$1',[payment]);
    assert.deepEqual(financial,{outcome:'unknown',disposition:'reconcile'});
    const pending=await t.db.one<{outcome:string}>('select outcome from incident_operations where correlation_id=$1',[order]);
    assert.equal(pending?.outcome,'pending');
    const events=await t.db.query('select event_kind from incident_operation_events where correlation_id=$1 order by occurred_at',[payment]);
    assert.deepEqual(events.map(x=>x.event_kind),['started','deadline_elapsed']);
  }finally{await t.close();}
});
