import type {Db,Queryable} from '../db/index.ts';
import {config} from '../config.ts';
import {batchJournalDigest,type BatchJournalInput} from '../services/incidentRecoveryBatchJournal.ts';
import {incidentBatchTerminalEvidence} from '../services/incidentRecoveryBatchRun.ts';
import type {IncidentAuthorityOperatorPolicy,RevokeAuthority} from './incidentBatchAuthorityOperator.ts';

type Policy=IncidentAuthorityOperatorPolicy;
type History={status:'unavailable'}|{status:'not_observed';requestId:string}|{
 status:'observed';requestId:string;phase:'reserved'|'dispatched'|'confirmed'|'not_dispatched';
 evidencePresent:boolean;noticeCount:number;next:'manual_review_only'};
type AuthorityHistory={status:'unavailable'}|{status:'observed';epoch:string;recorded:boolean;latest:boolean;revoked:boolean;next:'manual_review_only'};
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const hex=/^[a-f0-9]{64}$/;
const name=/^[A-Za-z_][A-Za-z0-9_-]{0,62}$/;
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.prototype.hasOwnProperty.call(v,k));
const unavailable=()=>({status:'unavailable'} as const);
function valid(db:Db,p:Policy|undefined):p is Policy{
 return !config.sandboxInstance&&db.driver==='pg'&&p?.enabled===true&&name.test(p.database)&&name.test(p.operatorLogin)&&
 /^[1-9][0-9]{0,9}$/.test(p.operatorOid)&&Number(p.operatorOid)<=4294967295&&uuid.test(p.ownerId)&&uuid.test(p.deploymentId);
}
async function inspect<T>(db:Db,p:Policy,fn:(q:Queryable)=>Promise<T>):Promise<T|{status:'unavailable'}>{
 const pin={...p};
 try{return await db.tx(async q=>{
   await q.query("select set_config('statement_timeout','5000ms',true),set_config('lock_timeout','5000ms',true)");
   const check=async()=> (await q.one<{ok:boolean}>(`select current_database()=$1 and session_user::text=$2 and current_user::text=$2
     and exists(select 1 from pg_catalog.pg_roles where rolname=session_user and oid=$3::oid and not rolsuper)
     and not pg_is_in_recovery() and current_setting('transaction_isolation')='read committed' as ok`,
     [pin.database,pin.operatorLogin,pin.operatorOid]))?.ok===true;
   if(!await check())return unavailable();
   const result=await fn(q);
   return await check()?result:unavailable();
 });}catch{return unavailable();}
}
const J='owner.incident.batch_journal.v1',E='owner.incident.batch_terminal.v1';
/** Exact request readback, not a lane reset or proof of nonexecution. The
 * original client command must be supplied, not merely a request ID. */
export function decodeIncidentBatchHistory(input:BatchJournalInput,raw:unknown):History{
 const digest=batchJournalDigest(input);
 if(!digest||!obj(raw)||!exact(raw,['events','notice_count'])||!Array.isArray(raw.events)||
   raw.events.length>4||typeof raw.notice_count!=='number'||!Number.isInteger(raw.notice_count)||
   raw.notice_count<0||raw.notice_count>input.limit)return unavailable();
 const count=raw.notice_count,requestId=input.requestId;
 if(raw.events.length===0)return count===0?{status:'not_observed',requestId}:unavailable();
 let previous=0n,authority:string|null=null,resultDigest:string|null=null,terminalDigest:string|null=null;
 const phases:string[]=[];
 let evidencePresent=false;
 for(const entry of raw.events){
   if(!obj(entry)||!exact(entry,['id','action','data'])||typeof entry.id!=='string'||!/^[1-9][0-9]{0,18}$/.test(entry.id)||
     BigInt(entry.id)<=previous||!obj(entry.data))return unavailable();
   previous=BigInt(entry.id);
   const d=entry.data;
   if(typeof d.authorityDigest!=='string'||!hex.test(d.authorityDigest)||(authority!==null&&authority!==d.authorityDigest))return unavailable();
   authority=d.authorityDigest;
   if(entry.action===J){
     if(!exact(d,['requestId','digest','authorityDigest','phase','resultDigest'])||d.requestId!==requestId||d.digest!==digest||
       typeof d.phase!=='string'||(d.phase==='confirmed'?(typeof d.resultDigest!=='string'||!hex.test(d.resultDigest)):d.resultDigest!==null))return unavailable();
     if(d.phase==='confirmed'){if(!evidencePresent||d.resultDigest!==terminalDigest)return unavailable();resultDigest=d.resultDigest as string;}
     else if(evidencePresent)return unavailable();
     phases.push(d.phase);
   }else if(entry.action===E){
     if(evidencePresent||phases.join(',')!=='reserved,dispatched'||!exact(d,['input','authorityDigest','requestDigest','resultDigest','page'])||
       !obj(d.input)||batchJournalDigest(d.input as BatchJournalInput)!==digest||d.requestDigest!==digest)return unavailable();
     const e=incidentBatchTerminalEvidence(input,d.page);
     if(!e||e.resultDigest!==d.resultDigest||e.page.counts.notified!==count)return unavailable();
     evidencePresent=true;terminalDigest=e.resultDigest;
   }else return unavailable();
 }
 const sequence=phases.join(','),phase=phases.at(-1);
 if(!['reserved','reserved,dispatched','reserved,not_dispatched','reserved,dispatched,confirmed'].includes(sequence)||
   (phase==='confirmed'&&(!evidencePresent||resultDigest!==terminalDigest))||
   ((phase==='reserved'||phase==='not_dispatched')&&(evidencePresent||count!==0)))return unavailable();
 return {status:'observed',requestId,phase:phase as 'reserved'|'dispatched'|'confirmed'|'not_dispatched',evidencePresent,noticeCount:count,next:'manual_review_only'};
}
export async function inspectIncidentBatchHistory(db:Db,p:Policy|undefined,input:BatchJournalInput):Promise<History>{
 if(!valid(db,p)||!batchJournalDigest(input))return unavailable();
 const command:BatchJournalInput={requestId:input.requestId,limit:input.limit,cursor:input.cursor?{...input.cursor}:null};
 const policy={...p};
 return inspect(db,policy,async q=>{
   const rows=await q.query<unknown>('select events,notice_count from incident_batch_control.inspect_batch_request($1::uuid,$2::uuid,$3::uuid)',
     [policy.deploymentId,policy.ownerId,command.requestId]);
   return rows.length===1?decodeIncidentBatchHistory(command,rows[0]):unavailable();
 });
}
/** Issuance/revocation receipt independent of live session. It reports
 * durable history only; latest does not imply live or unexpired authority. */
export async function inspectIncidentAuthorityEpoch(db:Db,p:Policy|undefined,input:RevokeAuthority):Promise<AuthorityHistory>{
 if(!valid(db,p)||!input||!uuid.test(input.epoch)||!hex.test(input.sessionHash)||
   (input.mode!=='run'&&input.mode!=='receipt'))return unavailable();
 const policy={...p},s={...input};
 return inspect(db,policy,async q=>{
   const rows=await q.query<unknown>('select epoch,recorded,latest,revoked from incident_batch_control.inspect_authority_epoch($1::uuid,$2::uuid,$3::text,$4::text,$5::uuid)',
     [policy.deploymentId,policy.ownerId,s.sessionHash,s.mode,s.epoch]);
   const a=rows[0];
   if(rows.length!==1||!obj(a)||!exact(a,['epoch','recorded','latest','revoked'])||a.epoch!==s.epoch||
     typeof a.recorded!=='boolean'||typeof a.latest!=='boolean'||typeof a.revoked!=='boolean'||
     (!a.recorded&&(a.latest||a.revoked)))return unavailable();
   return {status:'observed' as const,epoch:s.epoch,recorded:a.recorded,latest:a.latest,revoked:a.revoked,next:'manual_review_only' as const};
 });
}
