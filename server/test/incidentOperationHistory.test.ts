import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setup } from './helpers.ts';

test('incident schema retains distinct operations and deduplicates event IDs', {timeout:60000}, async () => {
  const t = await setup();
  try {
    const id = randomUUID(), other = randomUUID(), event = randomUUID();
    const start = '2026-11-29T12:00:00Z', deadline = '2026-11-29T12:05:00Z';
    for (const key of [id, other]) {
      await t.db.query(`insert into incident_operations
        (correlation_id, component, operation_kind, started_at, deadline_at, updated_at)
        values ($1,'orders','other',$2,$3,$2)`, [key,start,deadline]);
    }
    const insert = `insert into incident_operation_events
      (event_id,correlation_id,occurred_at,event_kind,reason_code)
      values ($1,$2,$3,'started','started')`;
    await t.db.query(insert,[event,id,start]);
    await assert.rejects(t.db.query(insert,[event,id,start]), {code:'23505'});
    await assert.rejects(t.db.query(insert,[event,other,start]), {code:'23505'});
    await assert.rejects(t.db.query(insert,[randomUUID(),randomUUID(),start]), {code:'23503'});
    const due = await t.db.query<{correlation_id:string}>(`select correlation_id from incident_operations
      where outcome='pending' and disposition='wait' and deadline_at <= $1`,[deadline]);
    assert.deepEqual(new Set(due.map(x=>x.correlation_id)), new Set([id,other]));
  } finally { await t.close(); }
});

test('incident schema rejects financial replay and inconsistent retry state', {timeout:60000}, async () => {
  const t = await setup();
  try {
    const id = randomUUID(), other = randomUUID();
    const start = '2026-11-29T12:00:00Z', deadline = '2026-11-29T12:05:00Z';
    const insert = `insert into incident_operations
      (correlation_id,component,operation_kind,started_at,deadline_at,updated_at)
      values ($1,'payments',$2,$3,$4,$3)`;
    await t.db.query(insert,[id,'financial',start,deadline]);
    await t.db.query(insert,[other,'other',start,deadline]);
    await assert.rejects(t.db.query(`update incident_operations set outcome='failed',
      disposition='schedule_retry',retry_not_before=$2 where correlation_id=$1`,[id,deadline]),{code:'23514'});
    await assert.rejects(t.db.query(`update incident_operations set disposition='schedule_retry',
      retry_not_before=$2 where correlation_id=$1`,[other,deadline]),{code:'23514'});
    await assert.rejects(t.db.query(`update incident_operations set outcome='failed',
      disposition='schedule_retry' where correlation_id=$1`,[other]),{code:'23514'});
    await assert.rejects(t.db.query(`update incident_operations set retries_completed=-1
      where correlation_id=$1`,[other]),{code:'23514'});
    await t.db.query(`update incident_operations set outcome='unknown',disposition='reconcile'
      where correlation_id=$1`,[id]);
    const row = await t.db.one<{outcome:string,disposition:string}>(`select outcome,disposition
      from incident_operations where correlation_id=$1`,[id]);
    assert.deepEqual(row,{outcome:'unknown',disposition:'reconcile'});
  } finally { await t.close(); }
});
