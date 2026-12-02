import test from 'node:test';
import assert from 'node:assert/strict';
import {config} from '../src/config.ts';
import type {Db,Queryable} from '../src/db/index.ts';
import {inspectIncidentBatchLane} from '../src/ops/incidentBatchReconcile.ts';
const p={enabled:true,database:'traksos',operatorLogin:'operator',operatorOid:'10001',deploymentId:'11111111-1111-1111-1111-111111111111',ownerId:'22222222-2222-2222-2222-222222222222'};
const request_id='33333333-3333-3333-3333-333333333333';
const row={request_id,phase:'dispatched',evidence_present:false,notice_count:2};
function fixture(rows:unknown[],ok=true){let calls=0;const q={one:async()=>({ok}),query:async(sql:string)=>{if(sql.includes('inspect_batch_lane')){calls++;return rows;}return [];}} as unknown as Queryable;return {db:{driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>fn(q)} as unknown as Db,calls:()=>calls};}
test('operator sees unresolved lane only as manual-review observation',async()=>{if(config.sandboxInstance)return;const f=fixture([row]);assert.deepEqual(await inspectIncidentBatchLane(f.db,p),{status:'observed',requestId:request_id,phase:'dispatched',evidencePresent:false,noticeCount:2,next:'manual_review_only'});assert.equal(f.calls(),1);});
test('empty explicitly acknowledged; denied principal never queries lane',async()=>{if(config.sandboxInstance)return;assert.deepEqual(await inspectIncidentBatchLane(fixture([{request_id:null,phase:'empty',evidence_present:false,notice_count:0}]).db,p),{status:'empty'});const f=fixture([row],false);assert.deepEqual(await inspectIncidentBatchLane(f.db,p),{status:'unavailable'});assert.equal(f.calls(),0);});
test('malformed, inconsistent or duplicate observations fail closed',async()=>{if(config.sandboxInstance)return;for(const rows of [[],[row,row],[{...row,phase:'confirmed'}],[{...row,phase:'reserved'}],[{...row,notice_count:26}]])assert.deepEqual(await inspectIncidentBatchLane(fixture(rows).db,p),{status:'unavailable'});});
