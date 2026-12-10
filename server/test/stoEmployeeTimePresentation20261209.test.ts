import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectStoCorrectionDraft,stoReadFailure} from '../../web/src/screens/stoEmployeeTimePresentation20261209.ts';
import {decodeStoTimeHistory,currentStoTimeHistory} from '../../web/src/screens/stoEmployeeTimeHistoryView.ts';
import type {StoCorrectionBasis} from '../../web/src/screens/stoEmployeeTimeCorrection.ts';
import type {StoTimeView} from '../../web/src/screens/stoEmployeeTimeView.ts';
const scope={stationId:'00000000-0000-4000-8000-000000000001',employeeId:'00000000-0000-4000-8000-000000000002',bookingId:'00000000-0000-4000-8000-000000000003'};
const context={...scope,actorId:'00000000-0000-4000-8000-000000000004',authorityEpoch:'a',sessionEpoch:'s'};
const summary:StoTimeView={...scope,revision:2,state:'finished',recordedClosedMs:1000,activeSinceMs:null,startedAtMs:1000,finishedAtMs:2000,corrections:0};
const basis:StoCorrectionBasis={...scope,revision:2,finishedAtMs:2000,allowedFromMs:0,recordedClosedMs:1000,corrections:0,intervals:[{startMs:1000,endMs:2000}]};
const iso=(n:number)=>new Date(n).toISOString();
test('strict history decoder excludes authority context and revalidates exact DTO',()=>{
 const raw={...scope,revision:2,corrections:0,entries:[]};
 const value=decodeStoTimeHistory(raw,context,summary);
 assert.deepEqual(value,raw);
 assert.deepEqual(currentStoTimeHistory({value,receivedAt:11},{value:summary,receivedAt:10},context,12),raw);
 assert.equal(currentStoTimeHistory({value,receivedAt:11},{value:summary,receivedAt:10},context,30010),null);
 assert.throws(()=>decodeStoTimeHistory({...raw,actorId:context.actorId},context,summary));
});
test('preview distinguishes no-op, zero, format and overlapping rows before consent',()=>{
 assert.equal(inspectStoCorrectionDraft(basis,[{start:iso(1000),end:iso(2000)}]).unchanged,true);
 assert.equal(inspectStoCorrectionDraft(basis,[]).totalMs,0);
 assert.equal(inspectStoCorrectionDraft(basis,[{start:iso(0),end:iso(500)}]).totalMs,500);
 assert.ok(inspectStoCorrectionDraft(basis,[{start:'2026-01-01',end:iso(500)}]).errors[0].start);
 assert.ok(inspectStoCorrectionDraft(basis,[{start:iso(0),end:iso(1500)},{start:iso(1000),end:iso(2000)}]).errors[1].start);
 assert.ok(inspectStoCorrectionDraft(basis,[{start:iso(0),end:iso(2001)}]).errors[0].end);
});
test('read denial is not a transient service failure',()=>{
 for(const status of [401,403,404])assert.equal(stoReadFailure({status}),'denied');
 assert.equal(stoReadFailure({status:503}),'unavailable');
});
