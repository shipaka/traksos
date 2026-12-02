import {createHash} from 'node:crypto';
import type {Db,Queryable} from '../db/index.ts';
import {config} from '../config.ts';
import {persistProtectedBatchNoticeLocked} from './incidentBatchProtectedNotice.ts';
import {processIncidentRecoveryBatch} from './incidentRecoveryBatch.ts';
import {batchJournalDigest,reserveIncidentBatch,grantIncidentBatchDispatch,settleIncidentBatch,
  type BatchJournalIdentity,type BatchJournalInput,type BatchJournalPolicy} from './incidentRecoveryBatchJournal.ts';

type BatchPolicy=NonNullable<Parameters<typeof processIncidentRecoveryBatch>[1]>;
type Page=Exclude<Awaited<ReturnType<typeof processIncidentRecoveryBatch>>,{status:'unavailable'}>;
type Result=Page|{status:'unavailable'|'uncertain'};
type Identity={actorId:string;sessionHash:string};
const keys=['notified','alreadyNotified','notDue','stale','unavailable','uncertain'] as const;
const hex=/^[a-f0-9]{64}$/;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const epoch=/^[A-Za-z0-9_-]{1,128}$/;
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,k:readonly string[])=>Object.keys(v).length===k.length&&k.every(x=>Object.prototype.hasOwnProperty.call(v,x));
const time=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=253402300799999;
const count=(v:unknown,n:number):v is number=>typeof v==='number'&&Number.isInteger(v)&&v>=0&&v<=n;
const uncertain=():Result=>({status:'uncertain'});
const unavailable=():Result=>({status:'unavailable'});
const cloneInput=(i:BatchJournalInput):BatchJournalInput=>({requestId:i.requestId,limit:i.limit,cursor:i.cursor?{...i.cursor}:null});
const clonePage=(p:Page):Page=>({...p,counts:{...p.counts},next:p.next?{...p.next}:null});
export type BatchTerminalEvidence={requestId:string;requestDigest:string;resultDigest:string;page:Page};
export type IncidentBatchRunPolicy={
  enabled:boolean;journal:BatchJournalPolicy;batch:BatchPolicy;
  current:(identity:BatchJournalIdentity)=>Promise<boolean>;
  // Independently enforced durable weighted admission, including global rate.
  reserveAdmission:(identity:BatchJournalIdentity,limit:number)=>Promise<boolean>;
  // Must lock the exact live authority until the outer transaction commits.
  authorizeItemLocked:(q:Queryable,identity:BatchJournalIdentity)=>Promise<boolean>;
  // Trusted internal evidence writer, not a client acknowledgement.
  // Persist immutable exact evidence, then P's verifier reads independently.
  persistTerminalEvidence:(identity:BatchJournalIdentity,evidence:BatchTerminalEvidence)=>Promise<boolean>;
};

/** Canonical strict commitment to one known terminal observation.
 * A page containing any uncertain item is not eligible for settlement. */
export function incidentBatchTerminalEvidence(input:BatchJournalInput,page:unknown):BatchTerminalEvidence|null{
  const requestDigest=batchJournalDigest(input);
  if(!requestDigest||!obj(page)||!exact(page,['status','observed','counts','next','scanExhausted'])||
    (page.status!=='partial'&&page.status!=='complete_page')||!count(page.observed,input.limit)||
    typeof page.scanExhausted!=='boolean'||!obj(page.counts)||!exact(page.counts,keys))return null;
  const raw=page.counts;
  if(!keys.every(k=>count(raw[k],input.limit))||raw.uncertain!==0)return null;
  const counts=Object.fromEntries(keys.map(k=>[k,raw[k]])) as Page['counts'];
  if(keys.reduce((n,k)=>n+counts[k],0)!==page.observed)return null;
  let next:Page['next']=null;
  if(page.scanExhausted){if(page.next!==null)return null;}
  else{
    const c=page.next;
    if(page.observed!==input.limit||!obj(c)||!exact(c,['correlationId','consumedAtMs'])||
      typeof c.correlationId!=='string'||!uuid.test(c.correlationId)||!time(c.consumedAtMs)||
      (input.cursor&&(c.consumedAtMs<input.cursor.consumedAtMs||
        (c.consumedAtMs===input.cursor.consumedAtMs&&c.correlationId<=input.cursor.correlationId))))return null;
    next={correlationId:c.correlationId,consumedAtMs:c.consumedAtMs};
  }
  if((page.status==='partial')!==(!page.scanExhausted||counts.unavailable>0||counts.stale>0))return null;
  const normalized:Page={status:page.status,observed:page.observed,counts,next,scanExhausted:page.scanExhausted};
  const resultDigest=createHash('sha256').update(JSON.stringify(['incident-batch-terminal-v1',requestDigest,
    normalized.status,normalized.observed,keys.map(k=>counts[k]),
    next?[next.correlationId,next.consumedAtMs]:null,normalized.scanExhausted])).digest('hex');
  return {requestId:input.requestId,requestDigest,resultDigest,page:normalized};
}

/** Internal composition only. No HTTP mount or retry. A reservation is
 * never released merely because this process lost its response. */
export async function runJournaledIncidentBatch(db:Db,p:IncidentBatchRunPolicy|undefined,
  identity:BatchJournalIdentity,raw:BatchJournalInput):Promise<Result>{
  if(config.sandboxInstance||db.driver!=='pg'||p?.enabled!==true||
    p.journal?.enabled!==true||p.batch?.enabled!==true||p.batch.notice?.enabled!==true||
    p.batch.notice.triage?.enabled!==true||p.journal.permanentOwnerId!==identity.actorId||
    p.batch.notice.triage.permanentOwnerId!==identity.actorId||!uuid.test(identity.actorId)||
    !hex.test(identity.sessionHash)||!epoch.test(identity.epoch)||!batchJournalDigest(raw)||
    typeof p.current!=='function'||typeof p.reserveAdmission!=='function'||
    typeof p.authorizeItemLocked!=='function'||typeof p.persistTerminalEvidence!=='function'||
    typeof p.journal.authorizeLocked!=='function'||typeof p.journal.verifyTerminalLocked!=='function'||
    typeof p.batch.authorizeDiscoveryLocked!=='function'||
    typeof p.batch.notice.authorizeNoticeLocked!=='function'||
    typeof p.batch.notice.triage.authorizeLocked!=='function')return unavailable();
  const i={actorId:identity.actorId,sessionHash:identity.sessionHash,epoch:identity.epoch},input=cloneInput(raw);
  const current=()=>p.current({...i});
  const journal=p.journal,batch=p.batch,notice=batch.notice,triage=notice.triage;
  let reservationStarted=false;
  try{
    if(await current()!==true||await p.reserveAdmission({...i},input.limit)!==true||await current()!==true)return unavailable();
    reservationStarted=true;
    const reserved=await reserveIncidentBatch(db,journal,i,input);
    if(reserved.status!=='reserved')return reserved.status==='uncertain'?uncertain():unavailable();
    if(await current()!==true)return uncertain();
    const dispatch=await grantIncidentBatchDispatch(db,journal,i,input);
    if(dispatch.status!=='dispatch_granted')return uncertain();
    // Even a lost grant response or a changed epoch must never start work.
    if(await current()!==true)return uncertain();
    const fence=async(q:Queryable,a:Identity)=>a.actorId===i.actorId&&a.sessionHash===i.sessionHash&&
      await p.authorizeItemLocked(q,{...i})===true;
    const scoped:BatchPolicy={...batch,
      authorizeDiscoveryLocked:async(q,a)=>await fence(q,a)&&await batch.authorizeDiscoveryLocked(q,a)===true,
      notice:{...notice,
        ...(notice.protectedBatchNotices===true?{persistNoticeLocked:(q,a,r,l,to,due)=>
          persistProtectedBatchNoticeLocked(q,i,input.requestId,a,r,l,to,due,triage.reviewWithinMs,notice.criticalAfterMs)}:{}),
        triage:{...triage,
        authorizeLocked:async(q,a,r,m)=>await fence(q,a)&&await triage.authorizeLocked(q,a,r,m)===true},
        authorizeNoticeLocked:async(q,a,r,l,to)=>await fence(q,a)&&await notice.authorizeNoticeLocked(q,a,r,l,to)===true}};
    const page=await processIncidentRecoveryBatch(db,scoped,i,input.limit,input.cursor);
    const evidence=incidentBatchTerminalEvidence(input,page);
    if(!evidence||await current()!==true)return uncertain();
    if(await p.persistTerminalEvidence({...i},{...evidence,page:clonePage(evidence.page)})!==true||
      await current()!==true)return uncertain();
    const settled=await settleIncidentBatch(db,journal,i,input,{kind:'confirmed',resultDigest:evidence.resultDigest});
    if(settled.status!=='confirmed'||settled.resultDigest!==evidence.resultDigest||await current()!==true)return uncertain();
    return clonePage(evidence.page);
  }catch{return reservationStarted?uncertain():unavailable();}
}
