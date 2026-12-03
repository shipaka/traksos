import { createHash } from 'node:crypto';
import { closeSync, constants, fstatSync, openSync, readSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { inspectDeferredSitrakEvidence } from './deferredSitrakEvidence.ts';

const digest=z.string().regex(/^[a-f0-9]{64}$/);
const blob=z.string().regex(/^[a-f0-9]{40}$/);
const rowId=z.number().int().positive();
const note=(max:number)=>z.string().trim().min(1).max(max).refine(v=>!/[\u0000-\u001f\u007f]/.test(v));
const sha=(data:string|Buffer)=>createHash('sha256').update(data).digest('hex');
const actions=z.enum(['hold','request_more_evidence','recommend_staging_review','reject_placeholder','link_as_context']);
const artifact=z.object({sha256:digest});
const evidenceShape=z.object({registryBlobSha:blob,dossiers:z.array(z.object({
  sourceRow:rowId,document:z.object({artifact}),observation:z.object({artifact}).optional()
}))});
const queueShape=z.object({rows:z.array(z.object({sourceRow:rowId,reason:z.string()}))});
const decision=z.object({
  sourceRow:rowId,action:actions,operator:note(120),reason:note(2000),
  at:z.string().datetime({offset:true}),evidenceSha256:digest
}).strict();
const eventBody=decision.extend({sequence:z.number().int().positive(),previousSha256:digest.nullable()});
const event=eventBody.extend({eventSha256:digest});
const journalSchema=z.object({
  schema:z.literal('traksos.dtc.deferred-decisions.v1'),registryBlobSha:blob,events:z.array(event).max(20000)
}).strict();
type Event=z.infer<typeof event>;
type Body=z.infer<typeof eventBody>;
const eventHash=(e:Body)=>sha(JSON.stringify([e.sequence,e.previousSha256,e.sourceRow,e.action,e.operator,e.reason,e.at,e.evidenceSha256]));
const maxBytes=50_000_000;
export type ArtifactStatus='hash_matches'|'missing'|'not_regular_or_unreadable'|'too_large'|'hash_mismatch';

// Local content-addressed store: only a SHA-256 basename is accepted, never a path from an evidence dossier.
// Refuse symlinks/non-regular files and bound actual bytes read, including files that grow during reading.
// Hash equality proves byte integrity only, not origin, authorship, rights or diagnostic accuracy.
export function checkLocalArtifact(root:string,hash:string):ArtifactStatus {
  digest.parse(hash);
  const path=join(realpathSync(root),hash);
  let fd:number|undefined;
  try {
    fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
    const before=fstatSync(fd);
    if(!before.isFile())return 'not_regular_or_unreadable';
    if(before.size>maxBytes)return 'too_large';
    const buffer=Buffer.alloc(64*1024), h=createHash('sha256');
    let total=0;
    for(;;){
      const n=readSync(fd,buffer,0,buffer.length,null);
      if(!n)break;
      total+=n;if(total>maxBytes)return 'too_large';
      h.update(buffer.subarray(0,n));
    }
    const after=fstatSync(fd);
    if(total!==before.size||after.size!==before.size||after.mtimeMs!==before.mtimeMs||after.ctimeMs!==before.ctimeMs)return 'not_regular_or_unreadable';
    return h.digest('hex')===hash?'hash_matches':'hash_mismatch';
  }catch(e){
    return (e as NodeJS.ErrnoException).code==='ENOENT'?'missing':'not_regular_or_unreadable';
  }finally{if(fd!==undefined)closeSync(fd);}
}

export function inspectDeferredDecisions(source:Buffer,registry:Buffer,evidenceBytes:Buffer,journalInput:unknown,verify:(hash:string)=>ArtifactStatus){
  const input:unknown=JSON.parse(evidenceBytes.toString('utf8'));
  const inspection=inspectDeferredSitrakEvidence(source,registry,input);
  const evidence=evidenceShape.parse(input);
  const rows=queueShape.parse(JSON.parse(registry.toString('utf8'))).rows;
  const byRow=new Map(rows.map(r=>[r.sourceRow,r]));
  const journal=journalSchema.parse(journalInput);
  if(journal.registryBlobSha!==evidence.registryBlobSha)throw Error('Journal registry blob mismatch');
  const currentEvidenceSha256=sha(evidenceBytes);
  let prev:string|null=null;
  let previousTime=-Infinity;
  const latest=new Map<number,Event>();
  for(const [i,e] of journal.events.entries()){
    if(!byRow.has(e.sourceRow))throw Error('Unknown journal source row '+e.sourceRow);
    if(e.sequence!==i+1||e.previousSha256!==prev||eventHash(e)!==e.eventSha256)throw Error('Broken journal chain at '+(i+1));
    const time=Date.parse(e.at);
    if(!Number.isFinite(time)||time<previousTime)throw Error('Journal timestamp out of order');
    previousTime=time;prev=e.eventSha256;latest.set(e.sourceRow,e);
  }
  const cache=new Map<string,ArtifactStatus>();
  function check(h:string){if(!cache.has(h))cache.set(h,verify(h));return cache.get(h)!;}
  const dossiers=evidence.dossiers.map((d,i)=>{
    const document=check(d.document.artifact.sha256);
    const observation=d.observation?check(d.observation.artifact.sha256):null;
    const blockers=[...inspection.entries[i].blockers];
    if(document!=='hash_matches')blockers.push('document_bytes_not_verified');
    if(observation!=='hash_matches')blockers.push('observation_bytes_not_verified');
    return {sourceRow:d.sourceRow,document,observation,blockers};
  });
  const state=rows.map(r=>{
    const last=latest.get(r.sourceRow);
    const related=dossiers.filter(d=>d.sourceRow===r.sourceRow);
    const stale=!!last&&last.evidenceSha256!==currentEvidenceSha256;
    const eligible=related.length===1&&related[0].blockers.length===0;
    const recommendationStillComplete=last?.action==='recommend_staging_review'&&eligible&&!stale;
    return {sourceRow:r.sourceRow,reason:r.reason,lastDecision:last??null,stale,eligibleForRecommendation:eligible,recommendationStillComplete:!!recommendationStillComplete,publicationAllowed:false};
  });
  return {journal,headSha256:prev,currentEvidenceSha256,dossiers,state,publishable:0};
}

// Returns a new journal snapshot; never overwrites an input, writes to DB or grants approval.
export function appendDeferredDecision(source:Buffer,registry:Buffer,evidenceBytes:Buffer,journalInput:unknown,verify:(hash:string)=>ArtifactStatus,request:unknown){
  const report=inspectDeferredDecisions(source,registry,evidenceBytes,journalInput,verify);
  const parsed=decision.extend({expectedHeadSha256:digest.nullable()}).parse(request);
  if(parsed.expectedHeadSha256!==report.headSha256)throw Error('Journal head changed');
  if(parsed.evidenceSha256!==report.currentEvidenceSha256)throw Error('Evidence revision changed');
  const r=report.state.find(x=>x.sourceRow===parsed.sourceRow);
  if(!r)throw Error('Unknown source row');
  const prev=report.journal.events.at(-1);
  if(prev&&Date.parse(parsed.at)<Date.parse(prev.at))throw Error('Decision timestamp precedes journal head');
  if(parsed.action==='recommend_staging_review'&&!r.eligibleForRecommendation)throw Error('Evidence blockers prevent recommendation');
  if(parsed.action==='reject_placeholder'&&r.reason!=='missing_identifier_placeholder')throw Error('Not a placeholder');
  if(parsed.action==='link_as_context'&&r.reason!=='possible_cause_link_not_independent_dtc')throw Error('Not a linked cause');
  if(report.journal.events.length>=20000)throw Error('Journal event limit reached');
  const {expectedHeadSha256,...fields}=parsed;
  const body:Body={...fields,sequence:report.journal.events.length+1,previousSha256:report.headSha256};
  const next=event.parse({...body,eventSha256:eventHash(body)});
  return {...report.journal,events:[...report.journal.events,next]};
}
