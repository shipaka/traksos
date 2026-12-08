import {test} from 'node:test';
import assert from 'node:assert/strict';
import {observeInsuranceReminderCycle} from '../src/services/incidentInsuranceSource.ts';
import {IncidentOperationJournal} from '../src/services/incidentOperationJournal.ts';
import {setup} from './helpers.ts';

test('insurance observer invokes existing worker exactly once and preserves its result',async()=>{
  const starts:any[]=[],observations:any[]=[];
  let calls=0;
  const journal={async start(p:any){starts.push(p);return 'recorded' as const;},async observe(p:any){observations.push(p);return 'recorded' as const;}};
  const result=await observeInsuranceReminderCycle(journal,async()=>{calls++;return 'original';},()=>1000);
  assert.equal(result,'original');assert.equal(calls,1);
  assert.equal(starts[0].component,'insurance');assert.equal(starts[0].operationKind,'other');
  assert.equal(starts[0].deadlineMs,601000);
  assert.equal(observations[0].correlationId,starts[0].correlationId);
  assert.equal(observations[0].outcome,'succeeded');
  assert.notEqual(starts[0].eventId,observations[0].eventId);
});
test('worker throw remains unknown and original error identity is preserved',async()=>{
  let calls=0;const observations:any[]=[];
  const error=new Error('private worker failure');
  const journal={async start(){return 'recorded' as const;},async observe(p:any){observations.push(p);return 'recorded' as const;}};
  await assert.rejects(observeInsuranceReminderCycle(journal,async()=>{calls++;throw error;},()=>1000),e=>e===error);
  assert.equal(calls,1);assert.equal(observations[0].outcome,'unknown');
  assert.ok(!JSON.stringify(observations).includes(error.message));
});
test('journal outage does not block or duplicate worker and does not mask original outcome',async()=>{
  let calls=0,observations=0;const warnings:string[]=[];
  const unavailable={async start(){throw Error('private');},async observe(){observations++;return 'recorded' as const;}};
  assert.equal(await observeInsuranceReminderCycle(unavailable,async()=>++calls,()=>1000,s=>warnings.push(s)),1);
  assert.equal(observations,0);assert.deepEqual(warnings,['start']);
  const brokenFinish={async start(){return 'recorded' as const;},async observe(){throw Error('private');}};
  assert.equal(await observeInsuranceReminderCycle(brokenFinish,async()=>++calls,()=>1000,s=>warnings.push(s)),2);
  assert.deepEqual(warnings,['start','observe']);
  const original=Error('original');
  await assert.rejects(observeInsuranceReminderCycle(brokenFinish,async()=>{calls++;throw original;},()=>1000,()=>{throw Error('logger');}),e=>e===original);
  assert.equal(calls,3);
});
test('PG source shows interrupted cycle as unknown and late confirmed completion in history',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const j=new IncidentOperationJournal(t.db),at=Date.parse('2026-11-29T12:00:00Z');
    let clock=at;
    const original=Error('private worker failure');
    await assert.rejects(observeInsuranceReminderCycle(j,async()=>{throw original;},()=>clock),e=>e===original);
    const failed=await t.db.one<{outcome:string;disposition:string}>("select outcome,disposition from incident_operations where component='insurance'");
    assert.deepEqual(failed,{outcome:'unknown',disposition:'manual_review'});
    await observeInsuranceReminderCycle(j,async()=>{
      clock=at+600000;assert.equal(await j.sweepExpired(clock),1);clock++;return true;
    },()=>clock);
    const rows=await t.db.query<{outcome:string;disposition:string}>("select outcome,disposition from incident_operations where component='insurance' order by updated_at");
    assert.deepEqual(rows,[{outcome:'unknown',disposition:'manual_review'},{outcome:'succeeded',disposition:'none'}]);
    const events=await t.db.query<{event_kind:string}>("select event_kind from incident_operation_events where event_kind='deadline_elapsed'");
    assert.equal(events.length,1);
  }finally{await t.close();}
});

test('unavailable or invalid registration clock never prevents the existing worker',async()=>{
  let calls=0,starts=0,observations=0;
  const journal={async start(){starts++;return 'recorded' as const;},async observe(){observations++;return 'recorded' as const;}};
  for(const now of [()=>{throw Error('private clock');},()=>NaN,()=>-1,()=>1.5,()=>253402300799999]){
    const warnings:string[]=[];
    assert.equal(await observeInsuranceReminderCycle(journal,async()=>++calls,now,s=>warnings.push(s)),calls);
    assert.deepEqual(warnings,['start']);
  }
  assert.equal(calls,5);assert.equal(starts,0);assert.equal(observations,0);
  const original=Error('original worker failure');
  await assert.rejects(observeInsuranceReminderCycle(journal,async()=>{calls++;throw original;},
    ()=>{throw Error('clock');},()=>{throw Error('logger');}),e=>e===original);
  assert.equal(calls,6);
});
test('failed or regressed finish clock never fabricates durable completion or masks result',async()=>{
  let starts=0,observations=0,calls=0;
  const journal={async start(){starts++;return 'recorded' as const;},async observe(){observations++;return 'recorded' as const;}};
  for(const end of [()=>999,()=>NaN,()=>Infinity,()=>{throw Error('private clock');}]){
    let reads=0;
    const now=()=>++reads===1?1000:end();
    const warnings:string[]=[];
    assert.equal(await observeInsuranceReminderCycle(journal,async()=>{calls++;return 'original';},now,s=>warnings.push(s)),'original');
    assert.deepEqual(warnings,['observe']);
  }
  let reads=0;
  const original=Error('worker failure');
  await assert.rejects(observeInsuranceReminderCycle(journal,async()=>{calls++;throw original;},
    ()=>++reads===1?1000:999,()=>{}),e=>e===original);
  assert.equal(starts,5);assert.equal(calls,5);assert.equal(observations,0);
});
