import {createHash} from 'node:crypto';
import type {Db,Queryable} from '../db/index.ts';
import {config} from '../config.ts';

const ACTION='owner.incident.batch_journal.v1';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const hex=/^[a-f0-9]{64}$/;
const epoch=/^[A-Za-z0-9_-]{1,128}$/;
const time=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=253402300799999;
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.prototype.hasOwnProperty.call(v,k));
export type BatchJournalIdentity={actorId:string;sessionHash:string;epoch:string};
export type BatchJournalInput={requestId:string;limit:number;cursor:{correlationId:string;consumedAtMs:number}|null};
type Phase='reserved'|'dispatched'|'not_dispatched'|'confirmed';
type Mode='reserve'|'dispatch'|'settle'|'receipt';
type Marker={requestId:string;digest:string;authorityDigest:string;phase:Phase;resultDigest:string|null};
type Row={id:string;actor_id:string;target:string;data:unknown};
export type BatchJournalPolicy={enabled:boolean;permanentOwnerId:string;
  // Must independently pin live session and epoch under a revocation lock.
  authorizeLocked:(q:Queryable,i:BatchJournalIdentity,mode:Mode)=>Promise<boolean>;
  // Independent positive evidence from trusted internal execution, not client ACK.
  verifyTerminalLocked:(q:Queryable,i:BatchJournalIdentity,requestId:string,digest:string,resultDigest:string)=>Promise<boolean>;
};
type Result={status:'unavailable'|'blocked'|'uncertain'|'unconfirmed'|'reserved'|'dispatch_granted'|'not_dispatched'}|
  {status:'confirmed';resultDigest:string};
const unavailable=():Result=>({status:'unavailable'});
function digest(v:unknown){return createHash('sha256').update(JSON.stringify(v)).digest('hex');}
export function batchJournalDigest(input:BatchJournalInput):string|null{
  if(!obj(input)||!exact(input,['requestId','limit','cursor'])||typeof input.requestId!=='string'||!uuid.test(input.requestId)||
    !Number.isInteger(input.limit)||input.limit<1||input.limit>25)return null;
  const c=input.cursor;
  if(c!==null&&(!obj(c)||!exact(c,['correlationId','consumedAtMs'])||typeof c.correlationId!=='string'||
    !uuid.test(c.correlationId)||!time(c.consumedAtMs)))return null;
  return digest(['incident-batch-v1',input.requestId,input.limit,c===null?null:[c.correlationId,c.consumedAtMs]]);
}
function decode(row:Row,owner:string):Marker|null{
  const d=row.data;
  if(!obj(d)||!exact(d,['requestId','digest','authorityDigest','phase','resultDigest'])||row.actor_id!==owner||
    typeof row.id!=='string'||!/^[1-9][0-9]{0,18}$/.test(row.id)||
    typeof d.requestId!=='string'||!uuid.test(d.requestId)||row.target!==d.requestId||
    typeof d.digest!=='string'||!hex.test(d.digest)||typeof d.authorityDigest!=='string'||!hex.test(d.authorityDigest)||
    (d.phase!=='reserved'&&d.phase!=='dispatched'&&d.phase!=='not_dispatched'&&d.phase!=='confirmed')||
    (d.phase==='confirmed'?(typeof d.resultDigest!=='string'||!hex.test(d.resultDigest)):d.resultDigest!==null))return null;
  return {requestId:d.requestId,digest:d.digest,authorityDigest:d.authorityDigest,phase:d.phase,resultDigest:d.resultDigest as string|null};
}
const terminal=(m:Marker)=>m.phase==='confirmed'||m.phase==='not_dispatched';
async function append(q:Queryable,i:BatchJournalIdentity,m:Marker){
  const owner=i.actorId;
  const row=await q.one<Row>(`select id,actor_id,target,data from incident_batch_control.append_batch_event($1::uuid,$2::text,$3::text,$4::jsonb,$5::text,$6::uuid)`,[owner,ACTION,m.requestId,m,i.sessionHash,i.epoch]);
  const found=row?decode(row,owner):null;
  if(!found||JSON.stringify(found)!==JSON.stringify(m))throw Error('batch_journal_ack_mismatch');
}
async function run(db:Db,p:BatchJournalPolicy|undefined,i:BatchJournalIdentity,input:BatchJournalInput,
  mode:Mode,settlement?:{kind:'not_dispatched'}|{kind:'confirmed';resultDigest:string}):Promise<Result>{
  const hash=batchJournalDigest(input);
  if(config.sandboxInstance||db.driver!=='pg'||p?.enabled!==true||
    typeof p.authorizeLocked!=='function'||typeof p.verifyTerminalLocked!=='function'||
    !uuid.test(p.permanentOwnerId)||i.actorId!==p.permanentOwnerId||!hex.test(i.sessionHash)||
    !epoch.test(i.epoch)||hash===null)return unavailable();
  const identity={...i},requestId=input.requestId,owner=p.permanentOwnerId;
  const authorityDigest=digest(['incident-batch-authority-v1',owner,identity.sessionHash,identity.epoch]);
  const requested=settlement?{...settlement}:undefined;
  if(mode==='settle'&&(!requested||(requested.kind==='confirmed'&&!hex.test(requested.resultDigest))))return unavailable();
  try{return await db.tx<Result>(async q=>{
    await q.query("select set_config('statement_timeout','5000ms',true),set_config('lock_timeout','5000ms',true)");
    if((await q.one<{primary:boolean}>('select not pg_is_in_recovery() as primary'))?.primary!==true)return unavailable();
    // Global serial lane. Never hold this lock while running batch items.
    if((await q.one<{acquired:boolean}>('select pg_try_advisory_xact_lock($1::int,$2::int) as acquired',[1414679379,18]))?.acquired!==true)return unavailable();
    const live=await q.one<{id:string}>(`select u.id::text from users u join sessions s on s.user_id=u.id
      where u.id=$1 and s.token_hash=$2 and s.expires_at>clock_timestamp() and u.status='active'
        and u.deleted_at is null and u.delete_requested_at is null and u.owner_id is null
        and u.roles=array['admin']::text[] and u.admin_preview_until is null for share of u,s`,[owner,identity.sessionHash]);
    if(live?.id!==owner||await p.authorizeLocked(q,{...identity},mode)!==true)return unavailable();
    const history=await q.query<Row>(`select id::text,actor_id::text,target,data from incident_batch_control.batch_events
      where action=$1 and target=$2 order by id limit 4`,[ACTION,requestId]);
    const markers:Marker[]=[];
    for(const row of history){
      const m=decode(row,owner);if(!m||m.digest!==hash||m.requestId!==requestId||(markers.length>0&&m.authorityDigest!==markers[0]!.authorityDigest))return {status:'blocked'};
      markers.push(m);
    }
    const sequence=markers.map(m=>m.phase).join(',');
    if(!['','reserved','reserved,dispatched','reserved,not_dispatched','reserved,dispatched,confirmed'].includes(sequence))
      return {status:'blocked'};
    const last=markers[markers.length-1];
    if(mode==='receipt'){
      if(last?.phase==='confirmed')return {status:'confirmed',resultDigest:last.resultDigest!};
      if(last?.phase==='not_dispatched')return {status:'not_dispatched'};
      return {status:'unconfirmed'};
    }
    // Latest global marker must be well-formed and refer to the current lane.
    // Requires protected append-only writer and no pruning of active history.
    const global=await q.one<Row>(`select id::text,actor_id::text,target,data from incident_batch_control.batch_events
      where action=$1 order by id desc limit 1`,[ACTION]);
    const lane=global?decode(global,owner):null;
    if(global&&!lane)return {status:'blocked'};
    if(mode==='reserve'){
      // Even exact replay is not a new authorization. Recover via receipt.
      if(last||(lane&&!terminal(lane)))return {status:'blocked'};
      await append(q,identity,{requestId,digest:hash,authorityDigest,phase:'reserved',resultDigest:null});
      return {status:'reserved'};
    }
    if(!last||!lane||lane.requestId!==requestId||lane.digest!==hash||lane.phase!==last.phase||lane.authorityDigest!==last.authorityDigest)
      return {status:'blocked'};
    if(mode==='dispatch'&&last.phase==='reserved'&&last.authorityDigest===authorityDigest){
      await append(q,identity,{requestId,digest:hash,authorityDigest,phase:'dispatched',resultDigest:null});
      return {status:'dispatch_granted'};
    }
    if(mode==='settle'&&requested?.kind==='not_dispatched'&&last.phase==='reserved'&&last.authorityDigest===authorityDigest){
      await append(q,identity,{requestId,digest:hash,authorityDigest,phase:'not_dispatched',resultDigest:null});
      return {status:'not_dispatched'};
    }
    if(mode==='settle'&&requested?.kind==='confirmed'&&last.phase==='dispatched'&&
      await p.verifyTerminalLocked(q,{...identity},requestId,hash,requested.resultDigest)===true){
      await append(q,identity,{requestId,digest:hash,authorityDigest:last.authorityDigest,phase:'confirmed',resultDigest:requested.resultDigest});
      return {status:'confirmed',resultDigest:requested.resultDigest};
    }
    return {status:'blocked'};
  });}catch{return mode==='receipt'?unavailable():{status:'uncertain'};}
}
export const reserveIncidentBatch=(db:Db,p:BatchJournalPolicy|undefined,i:BatchJournalIdentity,input:BatchJournalInput)=>run(db,p,i,input,'reserve');
export const grantIncidentBatchDispatch=(db:Db,p:BatchJournalPolicy|undefined,i:BatchJournalIdentity,input:BatchJournalInput)=>run(db,p,i,input,'dispatch');
export const settleIncidentBatch=(db:Db,p:BatchJournalPolicy|undefined,i:BatchJournalIdentity,input:BatchJournalInput,
  result:{kind:'not_dispatched'}|{kind:'confirmed';resultDigest:string})=>run(db,p,i,input,'settle',result);
export const readIncidentBatchReceipt=(db:Db,p:BatchJournalPolicy|undefined,i:BatchJournalIdentity,input:BatchJournalInput)=>run(db,p,i,input,'receipt');
