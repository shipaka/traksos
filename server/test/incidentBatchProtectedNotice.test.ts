import test from 'node:test';
import assert from 'node:assert/strict';
import type {Queryable} from '../src/db/index.ts';
import {persistProtectedBatchNoticeLocked} from '../src/services/incidentBatchProtectedNotice.ts';
const id='11111111-1111-1111-1111-111111111111',epoch='22222222-2222-2222-2222-222222222222',request='33333333-3333-3333-3333-333333333333';
const g={actorId:id,sessionHash:'a'.repeat(64),epoch},ref={correlationId:'44444444-4444-4444-4444-444444444444',attemptEventId:'55555555-5555-5555-5555-555555555555',consumedAtMs:100};
function fixture(rows:unknown[]){const calls:unknown[][]=[];const q={query:async(sql:string,v:unknown[])=>{calls.push([sql,...v]);return rows;}} as unknown as Queryable;return {q,calls};}
const invoke=(q:Queryable,recipient=id)=>persistProtectedBatchNoticeLocked(q,g,request,g,ref,'overdue',60100,60000,60000);
test('protected writer receives exact request and epoch; only owner',async()=>{const f=fixture([{status:'notified'}]);assert.equal(await invoke(f.q),'notified');assert.match(String(f.calls[0]![0]),/write_batch_notice/);assert.deepEqual(f.calls[0]!.slice(1,5),[id,g.sessionHash,epoch,request]);assert.equal(await invoke(f.q,epoch),'unavailable');assert.equal(f.calls.length,1);});
test('positive duplicate and denial are explicit',async()=>{assert.equal(await invoke(fixture([{status:'already_notified'}]).q),'already_notified');assert.equal(await invoke(fixture([]).q),'unavailable');});
test('invalid acknowledgement throws to roll back transaction',async()=>{for(const r of [[{status:'bad'}],[{status:'notified'},{status:'notified'}]])await assert.rejects(()=>invoke(fixture(r).q),/incident_batch_notice_ack/);});
test('invalid deadline and changed session never reach SQL',async()=>{const f=fixture([]);assert.equal(await persistProtectedBatchNoticeLocked(f.q,g,request,{...g,sessionHash:'b'.repeat(64)},ref,'overdue',60100,60000,60000),'unavailable');assert.equal(await persistProtectedBatchNoticeLocked(f.q,g,request,g,ref,'overdue',99,60000,60000),'unavailable');assert.equal(f.calls.length,0);});
