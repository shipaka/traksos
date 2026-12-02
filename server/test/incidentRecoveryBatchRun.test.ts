import test from 'node:test';
import assert from 'node:assert/strict';
import {config} from '../src/config.ts';
import type {Db,Queryable} from '../src/db/index.ts';
import {incidentBatchTerminalEvidence,runJournaledIncidentBatch,type IncidentBatchRunPolicy,type BatchTerminalEvidence} from '../src/services/incidentRecoveryBatchRun.ts';
import {readIncidentBatchReceipt} from '../src/services/incidentRecoveryBatchJournal.ts';
const id=(n:number)=>String(n).repeat(8)+'-1111-1111-1111-111111111111';
const actorId=id(1),identity={actorId,sessionHash:'a'.repeat(64),epoch:'e1'};
const input={requestId:id(2),limit:5,cursor:null};
const counts={notified:0,alreadyNotified:0,notDue:0,stale:0,unavailable:0,uncertain:0};
const page={status:'complete_page',observed:0,counts,next:null,scanExhausted:true};
function fixture(opts:{failDispatchAck?:boolean;denyDiscovery?:boolean}={}){
  const rows:{id:string;actor_id:string;target:string;data:any}[]=[],evidence:BatchTerminalEvidence[]=[];
  let scans=0,admission=0;
  const q={query:async(sql:string,params?:unknown[])=>{
    if(sql.includes('from incident_batch_control.batch_events'))return rows.filter(r=>r.target===params?.[1]).slice(0,4);
    if(sql.includes('date_trunc')){scans++;return [];}
    return [];
  },one:async(sql:string,params?:unknown[])=>{
    if(sql.includes('pg_is_in_recovery'))return {primary:true};
    if(sql.includes('pg_try_advisory'))return {acquired:true};
    if(sql.includes('join sessions'))return {id:actorId};
    if(sql.includes('incident_batch_control.append_batch_event(')){
      const row={id:String(rows.length+1),actor_id:String(params?.[0]),target:String(params?.[2]),data:params?.[3]};
      rows.push(row);
      return opts.failDispatchAck&&row.data.phase==='dispatched'?null:row;
    }
    if(sql.includes('from incident_batch_control.batch_events'))return rows[rows.length-1]??null;
    throw Error('unexpected SQL');
  }} as unknown as Queryable;
  const db={driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>{const n=rows.length;try{return await fn(q);}catch(e){rows.length=n;throw e;}}} as unknown as Db;
  const policy:IncidentBatchRunPolicy={enabled:true,current:async()=>true,
    reserveAdmission:async()=>{admission++;return true;},authorizeItemLocked:async()=>true,
    persistTerminalEvidence:async(_i,e)=>{evidence.push(e);return true;},
    journal:{enabled:true,permanentOwnerId:actorId,authorizeLocked:async()=>true,
      verifyTerminalLocked:async(_q,_i,r,d,h)=>evidence.some(e=>e.requestId===r&&e.requestDigest===d&&e.resultDigest===h)},
    batch:{enabled:true,authorizeDiscoveryLocked:async()=>!opts.denyDiscovery,
      notice:{enabled:true,criticalAfterMs:60000,authorizeNoticeLocked:async()=>true,
        triage:{enabled:true,reviewWithinMs:60000,permanentOwnerId:actorId,allowedAssigneeIds:[],authorizeLocked:async()=>true}}}};
  return {db,policy,rows,evidence,scans:()=>scans,admission:()=>admission};
}
test('terminal commitment covers exact command, counts, cursor and page status',()=>{
  const a=incidentBatchTerminalEvidence(input,page)!;
  assert.ok(a);assert.deepEqual(a.page,page);
  assert.notEqual(a.resultDigest,incidentBatchTerminalEvidence({...input,requestId:id(3)},page)?.resultDigest);
  const partial={status:'partial',observed:5,counts:{...counts,notDue:5},next:{correlationId:id(4),consumedAtMs:10},scanExhausted:false};
  assert.ok(incidentBatchTerminalEvidence(input,partial));
  for(const v of [{...page,secret:true},{...page,observed:1},{...partial,next:null},
    {...partial,counts:{...counts,notDue:4,uncertain:1}},{...page,status:'partial'}])assert.equal(incidentBatchTerminalEvidence(input,v),null);
  assert.equal(incidentBatchTerminalEvidence({...input,cursor:partial.next},partial),null);
});
test('real journal and batch compose once, with positive terminal receipt',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture();
  assert.deepEqual(await runJournaledIncidentBatch(f.db,f.policy,identity,input),page);
  assert.deepEqual(f.rows.map(r=>r.data.phase),['reserved','dispatched','confirmed']);
  assert.equal(f.scans(),1);assert.equal(f.evidence.length,1);
  assert.deepEqual(await readIncidentBatchReceipt(f.db,f.policy.journal,identity,input),{status:'confirmed',resultDigest:f.evidence[0]!.resultDigest});
  assert.deepEqual(await runJournaledIncidentBatch(f.db,f.policy,identity,input),{status:'unavailable'});
  assert.equal(f.scans(),1);
});
test('disabled, admission denied or revoked before reserve cannot append',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture();
  for(const p of [undefined,{...f.policy,reserveAdmission:async()=>false},{...f.policy,current:async()=>false}])
    assert.deepEqual(await runJournaledIncidentBatch(f.db,p,identity,input),{status:'unavailable'});
  assert.equal(f.rows.length,0);assert.equal(f.scans(),0);
});
test('ambiguous dispatch acknowledgement never starts batch or grants automatic replay',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture({failDispatchAck:true});
  assert.deepEqual(await runJournaledIncidentBatch(f.db,f.policy,identity,input),{status:'uncertain'});
  assert.equal(f.scans(),0);
  assert.deepEqual(await runJournaledIncidentBatch(f.db,f.policy,identity,{...input,requestId:id(3)}),{status:'unavailable'});
  assert.equal(f.scans(),0);
});
test('epoch loss or denied locked item authority prevents discovery',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture();let calls=0;
  assert.deepEqual(await runJournaledIncidentBatch(f.db,{...f.policy,current:async()=>++calls<4},identity,input),{status:'uncertain'});
  assert.equal(f.scans(),0);
  const g=fixture();
  assert.deepEqual(await runJournaledIncidentBatch(g.db,{...g.policy,authorizeItemLocked:async()=>false},identity,input),{status:'uncertain'});
  assert.equal(g.scans(),0);assert.equal(g.rows.length,2);
});
test('no terminal evidence, denied independent verification or unavailable scan keeps lane unresolved',async()=>{
  if(config.sandboxInstance)return;
  for(const variant of ['persist','verify','discovery']){
    const f=fixture({denyDiscovery:variant==='discovery'});
    const p={...f.policy,persistTerminalEvidence:variant==='persist'?async()=>false:f.policy.persistTerminalEvidence,
      journal:{...f.policy.journal,verifyTerminalLocked:variant==='verify'?async()=>false:f.policy.journal.verifyTerminalLocked}};
    assert.deepEqual(await runJournaledIncidentBatch(f.db,p,identity,input),{status:'uncertain'});
    assert.deepEqual(f.rows.map(r=>r.data.phase),['reserved','dispatched']);
    assert.deepEqual(await runJournaledIncidentBatch(f.db,p,identity,{...input,requestId:id(3)}),{status:'unavailable'});
  }
});
test('loss of disclosure after terminal settlement hides counts but does not erase receipt',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture();let calls=0;
  const p={...f.policy,current:async()=>++calls<7};
  assert.deepEqual(await runJournaledIncidentBatch(f.db,p,identity,input),{status:'uncertain'});
  assert.equal(f.rows.at(-1)?.data.phase,'confirmed');
  assert.equal((await readIncidentBatchReceipt(f.db,f.policy.journal,identity,input)).status,'confirmed');
});
