import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setup } from './helpers.ts';
import { IncidentOperationJournal } from '../src/services/incidentOperationJournal.ts';

const startMs=Date.parse('2026-11-29T12:00:00Z');
const deadlineMs=startMs+60000;
const fixture=()=>({correlationId:randomUUID(),eventId:randomUUID(),component:'orders' as const,
  operationKind:'other' as const,startedMs:startMs,deadlineMs});

test('journal start and observations are atomic and identical redelivery is idempotent', {timeout:60000}, async()=>{
  const t=await setup();
  try {
    const j=new IncidentOperationJournal(t.db), p=fixture();
    const results=await Promise.all([j.start(p),j.start(p)]);
    assert.deepEqual(results.sort(),['duplicate','recorded']);
    const observation={correlationId:p.correlationId,eventId:randomUUID(),atMs:startMs+1,outcome:'succeeded' as const};
    assert.equal(await j.observe(observation),'recorded');
    assert.equal(await j.observe(observation),'duplicate');
    assert.equal(await j.start(p),'duplicate');
    await assert.rejects(j.observe({...observation,outcome:'failed'}),/incident_event_conflict/);
    await assert.rejects(j.observe({...observation,eventId:randomUUID(),outcome:'failed'}),/incident_invalid_transition/);
    const row=await t.db.one<{outcome:string;disposition:string}>(
      'select outcome,disposition from incident_operations where correlation_id=$1',[p.correlationId]);
    assert.deepEqual(row,{outcome:'succeeded',disposition:'none'});
    assert.equal((await t.db.one<{n:number}>('select count(*)::int as n from incident_operation_events where correlation_id=$1',[p.correlationId]))?.n,2);
  } finally {await t.close();}
});

test('event ID conflict across operations rolls back the new operation', {timeout:60000}, async()=>{
  const t=await setup();
  try {
    const j=new IncidentOperationJournal(t.db), p=fixture(), other={...fixture(),eventId:p.eventId};
    await j.start(p);
    await assert.rejects(j.start(other),/incident_event_conflict/);
    assert.equal(await t.db.one('select correlation_id from incident_operations where correlation_id=$1',[other.correlationId]),null);
    await assert.rejects(j.start({...p,deadlineMs:deadlineMs+1}),/incident_operation_conflict/);
    await assert.rejects(j.start({...fixture(),component:'payments'}),/incident_invalid_operation/);
  } finally {await t.close();}
});

test('bounded concurrent deadline scans record uncertainty once and permit late confirmation', {timeout:60000}, async()=>{
  const t=await setup();
  try {
    const j=new IncidentOperationJournal(t.db), p=fixture(),
      money={...fixture(),component:'payments' as const,operationKind:'financial' as const};
    await j.start(p); await j.start(money);
    assert.equal(await j.sweepExpired(deadlineMs-1),0);
    const batches=await Promise.all([j.sweepExpired(deadlineMs,1),j.sweepExpired(deadlineMs,1)]);
    assert.equal(batches.reduce((a,b)=>a+b,0),2);
    assert.equal(await j.sweepExpired(deadlineMs),0);
    const rows=await t.db.query<{operation_kind:string;outcome:string;disposition:string}>(
      'select operation_kind,outcome,disposition from incident_operations order by operation_kind');
    assert.deepEqual(rows,[{operation_kind:'financial',outcome:'unknown',disposition:'reconcile'},
      {operation_kind:'other',outcome:'unknown',disposition:'manual_review'}]);
    assert.equal((await t.db.one<{n:number}>("select count(*)::int as n from incident_operation_events where event_kind='deadline_elapsed'"))?.n,2);
    await assert.rejects(j.observe({correlationId:money.correlationId,eventId:randomUUID(),atMs:startMs+1,outcome:'succeeded'}),/incident_stale_observation/);
    await j.observe({correlationId:money.correlationId,eventId:randomUUID(),atMs:deadlineMs+1,outcome:'succeeded'});
    assert.deepEqual(await t.db.one('select outcome,disposition from incident_operations where correlation_id=$1',[money.correlationId]),{outcome:'succeeded',disposition:'none'});
  } finally {await t.close();}
});

test('a recorded financial failure is reconciliation only', {timeout:60000}, async()=>{
  const t=await setup();
  try {
    const j=new IncidentOperationJournal(t.db),p={...fixture(),component:'refunds' as const,operationKind:'financial' as const};
    await j.start(p);
    await j.observe({correlationId:p.correlationId,eventId:randomUUID(),atMs:startMs+5,outcome:'failed'});
    assert.deepEqual(await t.db.one('select outcome,disposition from incident_operations where correlation_id=$1',[p.correlationId]),{outcome:'failed',disposition:'reconcile'});
  } finally {await t.close();}
});
