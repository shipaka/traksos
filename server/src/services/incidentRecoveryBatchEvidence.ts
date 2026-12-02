import {createHash} from 'node:crypto';
import type {Db,Queryable} from '../db/index.ts';
import {config} from '../config.ts';
import {batchJournalDigest,type BatchJournalIdentity,type BatchJournalInput} from './incidentRecoveryBatchJournal.ts';
import {incidentBatchTerminalEvidence,type BatchTerminalEvidence} from './incidentRecoveryBatchRun.ts';

const JOURNAL='owner.incident.batch_journal.v1';
const ACTION='owner.incident.batch_terminal.v1';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const hex=/^[a-f0-9]{64}$/;
const epoch=/^[A-Za-z0-9_-]{1,128}$/;
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,k:readonly string[])=>Object.keys(v).length===k.length&&k.every(x=>Object.prototype.hasOwnProperty.call(v,x));
type Row={id:string;actor_id:string;target:string;data:unknown};
type Envelope={input:BatchJournalInput;authorityDigest:string;requestDigest:string;resultDigest:string;page:BatchTerminalEvidence['page']};
export type BatchEvidencePolicy={enabled:boolean;permanentOwnerId:string;
  // Must independently pin live authority until the transaction commits.
  authorizeLocked:(q:Queryable,i:BatchJournalIdentity,mode:'write'|'verify'|'receipt')=>Promise<boolean>};
type Receipt={status:'unavailable'|'unconfirmed'|'not_dispatched'}|
  {status:'confirmed';page:BatchTerminalEvidence['page'];resultDigest:string};
const unavailable=():Receipt=>({status:'unavailable'});
const authority=(i:BatchJournalIdentity)=>createHash('sha256').update(JSON.stringify(['incident-batch-authority-v1',i.actorId,i.sessionHash,i.epoch])).digest('hex');
const valid=(p:BatchEvidencePolicy|undefined,i:BatchJournalIdentity):p is BatchEvidencePolicy=>
  !config.sandboxInstance&&p?.enabled===true&&typeof p.authorizeLocked==='function'&&
  uuid.test(p.permanentOwnerId)&&i.actorId===p.permanentOwnerId&&hex.test(i.sessionHash)&&epoch.test(i.epoch);
const rowValid=(r:Row,owner:string,requestId:string)=>r.actor_id===owner&&r.target===requestId&&
  typeof r.id==='string'&&/^[1-9][0-9]{0,18}$/.test(r.id);
function decode(r:Row,owner:string,requestId:string):Envelope|null{
  const d=r.data;
  if(!rowValid(r,owner,requestId)||!obj(d)||!exact(d,['input','authorityDigest','requestDigest','resultDigest','page'])||
    !obj(d.input)||typeof d.authorityDigest!=='string'||!hex.test(d.authorityDigest))return null;
  const input=d.input as unknown as BatchJournalInput;
  if(input.requestId!==requestId)return null;
  const e=incidentBatchTerminalEvidence(input,d.page);
  if(!e||e.requestDigest!==d.requestDigest||e.resultDigest!==d.resultDigest)return null;
  return {input:{requestId:input.requestId,limit:input.limit,cursor:input.cursor?{...input.cursor}:null},
    authorityDigest:d.authorityDigest,requestDigest:e.requestDigest,resultDigest:e.resultDigest,page:e.page};
}
async function evidence(q:Queryable,owner:string,requestId:string){
  const rows=await q.query<Row>(`select id::text,actor_id::text,target,data from incident_batch_control.batch_events
    where action=$1 and target=$2 order by id limit 2`,[ACTION,requestId]);
  return {absent:rows.length===0,value:rows.length===1?decode(rows[0]!,owner,requestId):null};
}
async function chain(q:Queryable,owner:string,requestId:string,requestDigest:string){
  const rows=await q.query<Row>(`select id::text,actor_id::text,target,data from incident_batch_control.batch_events
    where action=$1 and target=$2 order by id limit 4`,[JOURNAL,requestId]);
  let a:string|null=null,result:string|null=null;
  const phases:string[]=[];
  for(const r of rows){
    const d=r.data;
    if(!rowValid(r,owner,requestId)||!obj(d)||!exact(d,['requestId','digest','authorityDigest','phase','resultDigest'])||
      d.requestId!==requestId||d.digest!==requestDigest||typeof d.authorityDigest!=='string'||!hex.test(d.authorityDigest)||
      (a!==null&&a!==d.authorityDigest)||typeof d.phase!=='string'||
      (d.phase==='confirmed'?(typeof d.resultDigest!=='string'||!hex.test(d.resultDigest)):d.resultDigest!==null))return null;
    a=d.authorityDigest;phases.push(d.phase);result=d.resultDigest as string|null;
  }
  const phase=phases.join(',');
  if(!['','reserved','reserved,dispatched','reserved,not_dispatched','reserved,dispatched,confirmed'].includes(phase))return null;
  return {phase,authorityDigest:a,resultDigest:result};
}
async function gate(q:Queryable,p:BatchEvidencePolicy,i:BatchJournalIdentity,mode:'write'|'receipt'){
  await q.query("select set_config('statement_timeout','5000ms',true),set_config('lock_timeout','5000ms',true)");
  if((await q.one<{primary:boolean}>('select not pg_is_in_recovery() as primary'))?.primary!==true)return false;
  if((await q.one<{acquired:boolean}>('select pg_try_advisory_xact_lock($1::int,$2::int) as acquired',[1414679379,18]))?.acquired!==true)return false;
  return live(q,p,i,mode);
}
async function live(q:Queryable,p:BatchEvidencePolicy,i:BatchJournalIdentity,mode:'write'|'verify'|'receipt'){
  const r=await q.one<{id:string}>(`select u.id::text from users u join sessions s on s.user_id=u.id
    where u.id=$1 and s.token_hash=$2 and s.expires_at>clock_timestamp() and u.status='active'
      and u.deleted_at is null and u.delete_requested_at is null and u.owner_id is null
      and u.roles=array['admin']::text[] and u.admin_preview_until is null for share of u,s`,[i.actorId,i.sessionHash]);
  return r?.id===i.actorId&&await p.authorizeLocked(q,{...i},mode)===true;
}
/** Internal Q writer only: never accept a browser-supplied result. Original
 * dispatch authority and exact request must still be bound under P lock. */
export async function persistIncidentBatchEvidence(db:Db,p:BatchEvidencePolicy|undefined,i:BatchJournalIdentity,
  input:BatchJournalInput,raw:BatchTerminalEvidence):Promise<boolean>{
  if(db.driver!=='pg'||!valid(p,i))return false;
  const e=incidentBatchTerminalEvidence(input,raw?.page);
  if(!e||raw.requestId!==e.requestId||raw.requestDigest!==e.requestDigest||raw.resultDigest!==e.resultDigest)return false;
  const identity={...i},owner=i.actorId;
  const envelope:Envelope={input:{requestId:input.requestId,limit:input.limit,cursor:input.cursor?{...input.cursor}:null},
    authorityDigest:authority(identity),requestDigest:e.requestDigest,resultDigest:e.resultDigest,page:e.page};
  try{return await db.tx(async q=>{
    if(!await gate(q,p,identity,'write'))return false;
    const c=await chain(q,owner,e.requestId,e.requestDigest);
    if(c?.phase!=='reserved,dispatched'||c.authorityDigest!==envelope.authorityDigest)return false;
    const prior=await evidence(q,owner,e.requestId);
    if(!prior.absent)return prior.value?.authorityDigest===envelope.authorityDigest&&
      prior.value.requestDigest===e.requestDigest&&prior.value.resultDigest===e.resultDigest;
    const r=await q.one<Row>(`select id,actor_id,target,data from incident_batch_control.append_batch_event($1::uuid,$2::text,$3::text,$4::jsonb,$5::text,$6::uuid)`,[owner,ACTION,e.requestId,envelope,identity.sessionHash,identity.epoch]);
    const v=r?decode(r,owner,e.requestId):null;
    if(!v||v.authorityDigest!==envelope.authorityDigest||v.requestDigest!==e.requestDigest||
      v.resultDigest!==e.resultDigest)throw Error('incident_batch_evidence_ack_mismatch');
    return true;
  });}catch{return false;}
}
/** For P.verifyTerminalLocked only: P already owns primary transaction and
 * the journal lock; no nested transaction or separate connection. */
export async function verifyIncidentBatchEvidenceLocked(q:Queryable,p:BatchEvidencePolicy|undefined,i:BatchJournalIdentity,
  requestId:string,requestDigest:string,resultDigest:string):Promise<boolean>{
  if(!valid(p,i)||!uuid.test(requestId)||!hex.test(requestDigest)||!hex.test(resultDigest))return false;
  if(!await live(q,p,i,'verify'))return false;
  const c=await chain(q,i.actorId,requestId,requestDigest);
  if(c?.phase!=='reserved,dispatched')return false;
  const {value}=await evidence(q,i.actorId,requestId);
  return !!value&&value.authorityDigest===c.authorityDigest&&value.requestDigest===requestDigest&&value.resultDigest===resultDigest;
}
/** Read-only recovery; evidence alone is not a confirmed P settlement.
 * Missing, corrupt or unconfirmed history never permits replay. */
export async function readConfirmedIncidentBatchPage(db:Db,p:BatchEvidencePolicy|undefined,i:BatchJournalIdentity,
  input:BatchJournalInput):Promise<Receipt>{
  const requestDigest=batchJournalDigest(input);
  if(db.driver!=='pg'||!valid(p,i)||!requestDigest)return unavailable();
  const identity={...i},requestId=input.requestId;
  try{return await db.tx<Receipt>(async q=>{
    if(!await gate(q,p,identity,'receipt'))return unavailable();
    const c=await chain(q,i.actorId,requestId,requestDigest);
    if(!c)return unavailable();
    if(c.phase==='reserved,not_dispatched')return {status:'not_dispatched'};
    if(c.phase!=='reserved,dispatched,confirmed')return {status:'unconfirmed'};
    const {value}=await evidence(q,i.actorId,requestId);
    if(!value||value.requestDigest!==requestDigest||value.resultDigest!==c.resultDigest||
      value.authorityDigest!==c.authorityDigest||!await live(q,p,identity,'receipt'))return unavailable();
    return {status:'confirmed',page:value.page,resultDigest:value.resultDigest};
  });}catch{return unavailable();}
}
