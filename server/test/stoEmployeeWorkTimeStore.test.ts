import test from 'node:test';
import assert from 'node:assert/strict';
import type { Db, Queryable } from '../src/db/index.ts';
import { parseStoTimeCommand, StoEmployeeWorkTimeStore, type StoTimeActor } from '../src/services/stoEmployeeWorkTimeStore.ts';
import type { StoWorkEvent } from '../src/domain/stoEmployeeWorkTime.ts';

const uid = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12,'0');
const actor: StoTimeActor = { sessionId:'test-session', user:{ id:uid(1),phone:'',name:null,
  roles:['service'],status:'active',owner_id:null } };
const command = (n:number, action='start', bookingId=uid(2)) => ({
  stationId:uid(3), employeeId:uid(1), bookingId, requestId:uid(n+100),
  expectedRevision:n, action,
});
type Row = {revision:number; event:StoWorkEvent; command:unknown};
function fixture() {
  const rows: Row[] = [];
  let allowed = true, live = true, booking = true, status = 'in_work', clock = 100;
  const queries: string[] = [];
  const q = {
    async one(sql:string, p:unknown[] = []) {
      queries.push(sql);
      if (sql.includes('from users')) return live ? {id:actor.user.id} : null;
      if (sql.includes('from service_bookings')) return booking ? {status} : null;
      if (sql.includes('clock_timestamp')) return {ms:String(clock++)};
      if (sql.includes('count(*)')) return {n:String(rows.length),bytes:String(JSON.stringify(rows).length)};
      if (sql.includes('request_id=$3')) return rows.find(r=>r.event.id===p[2]) ?? null;
      throw new Error('unexpected one');
    },
    async query(sql:string, p:unknown[] = []) {
      queries.push(sql);
      if (sql.includes('pg_advisory')) return [];
      if (sql.includes('order by revision')) return rows.slice();
      if (sql.includes('insert into')) {
        rows.push({revision:Number(p[2]),event:JSON.parse(String(p[4])),command:JSON.parse(String(p[5]))});
        return [];
      }
      throw new Error('unexpected query');
    },
  } as unknown as Queryable;
  const db = {driver:'pg',tx:async <T>(fn:(q:Queryable)=>Promise<T>)=>fn(q)} as unknown as Db;
  const store = new StoEmployeeWorkTimeStore(db,{authorize:async()=>allowed});
  return {store,rows,queries,deny:()=>{allowed=false;},revoke:()=>{live=false;},
    close:()=>{status='closed';},missingBooking:()=>{booking=false;}};
}
test('strict command refuses actor/time, extra keys and malformed identifiers',()=>{
  assert.throws(()=>parseStoTimeCommand({...command(0),actorId:uid(1)}),/sto_time_invalid_command/);
  assert.throws(()=>parseStoTimeCommand({...command(0),recordedAtMs:100}),/sto_time_invalid_command/);
  assert.throws(()=>parseStoTimeCommand({...command(0),employeeId:'bad'}),/sto_time_invalid_command/);
  assert.throws(()=>parseStoTimeCommand({...command(0,'correct'),reason:' ',intervals:[]}),/sto_time_invalid_command/);
});
test('exact retry returns original revision and clock even after later events',async()=>{
  const f=fixture(), c=command(0);
  const a=await f.store.append(actor,c);
  await f.store.append(actor,command(1,'pause'));
  const b=await f.store.append(actor,c);
  assert.equal(b.revision,a.revision);
  assert.equal(b.recordedAtMs,a.recordedAtMs);
  assert.equal(b.replayed,true);
  assert.equal(f.rows.length,2);
  assert.match(f.queries[0],/pg_advisory_xact_lock/);
  await assert.rejects(f.store.append(actor,{...c,bookingId:uid(9)}),/sto_time_retry_mismatch/);
});
test('current authority rechecked before request probe or replay',async()=>{
  const f=fixture();
  await f.store.append(actor,command(0));
  f.deny();
  const before=f.queries.length;
  await assert.rejects(f.store.append(actor,command(0)),/Нет доступа/);
  assert.equal(f.queries.slice(before).some(q=>q.includes('request_id=$3')),false);
  assert.equal(f.rows.length,1);
});
test('revoked user and foreign or missing booking fail before writes',async()=>{
  const f=fixture(); f.revoke();
  await assert.rejects(f.store.append(actor,command(0)),/Нет доступа/);
  const g=fixture(); g.missingBooking();
  await assert.rejects(g.store.append(actor,command(0)),/Нет доступа/);
  assert.equal(f.rows.length+g.rows.length,0);
});
test('stale revision, overlap and closed booking cannot create new active work',async()=>{
  const f=fixture();
  await f.store.append(actor,command(0));
  await assert.rejects(f.store.append(actor,{...command(1),expectedRevision:0}),/sto_time_revision_changed/);
  await assert.rejects(f.store.append(actor,command(1,'start',uid(9))),/sto_time_transition_or_overlap/);
  f.close();
  await f.store.append(actor,command(1,'finish'));
  await assert.rejects(f.store.append(actor,command(2,'start',uid(9))),/sto_time_booking_not_active/);
  assert.equal(f.rows.length,2);
});
test('non-PG driver fails closed',()=>{
  assert.throws(()=>new StoEmployeeWorkTimeStore({driver:'mini'} as Db,{authorize:async()=>true}),/requires PostgreSQL/);
});
