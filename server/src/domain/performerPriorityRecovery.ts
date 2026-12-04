import { assessPerformerReliability, type ReliabilityCause, type ReliabilityPolicy } from './performerReliability.ts';

export type RecoveryPolicy={minimumElapsedMs:number;minimumCleanJobs:number};
export type RecoveryPreview=
  | {status:'blocked';reason:'invalid_input'|'incomplete_evidence'|'safety_review'|'unresolved_review'|'current_demotion'|'insufficient_sample'|'recovery_policy_required'|'recovery_evidence_incomplete'|'new_serious_violation'|'recovery_requirements_not_met'}
  | {status:'review_candidate';basis:'corrected_findings'|'sustained_work'};

const instant=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const positive=(v:unknown):v is number=>instant(v)&&v>0;

/** Advisory only, for a previously recorded ordinary search demotion.
 * Inputs must be scoped to one performer by an authoritative adapter.
 * Neither a timer nor this result changes any ranking or safety eligibility.
 */
export function previewPriorityRecovery(input:{
  nowMs:number;demotedAtMs:number;demotionCauseIds:readonly string[];
  reliabilityPolicy:ReliabilityPolicy|null;recoveryPolicy:RecoveryPolicy|null;
  completeEvidence:boolean;observedJobs:number;causes:readonly ReliabilityCause[];
  unresolvedSafetyReview:boolean;
  workEvidence:{complete:boolean;fromMs:number;throughMs:number;cleanJobs:number}|null;
}):RecoveryPreview {
  const block=(reason:Extract<RecoveryPreview,{status:'blocked'}>['reason']):RecoveryPreview=>({status:'blocked',reason});
  if(!instant(input.nowMs)||!instant(input.demotedAtMs)||input.demotedAtMs>input.nowMs||
    !Array.isArray(input.demotionCauseIds)||input.demotionCauseIds.length<2||
    input.demotionCauseIds.some(id=>typeof id!=='string'||!id||id!==id.trim())||
    new Set(input.demotionCauseIds).size!==input.demotionCauseIds.length||
    typeof input.unresolvedSafetyReview!=='boolean')return block('invalid_input');
  const current=assessPerformerReliability({nowMs:input.nowMs,policy:input.reliabilityPolicy,
    completeEvidence:input.completeEvidence,observedJobs:input.observedJobs,causes:input.causes});
  if(input.unresolvedSafetyReview||current.status==='manual_safety_review')return block('safety_review');
  if(current.status==='unknown')return block('incomplete_evidence');
  const byId=new Map(input.causes.map(c=>[c.causeId,c]));
  const original=input.demotionCauseIds.map(id=>byId.get(id));
  if(original.some(c=>!c))return block('incomplete_evidence');
  // An open or appealed serious/safety matter cannot establish a clean interval.
  if(input.causes.some(c=>(c.decision==='pending'||c.decision==='appealed')&&
      (c.severity!=='ordinary'||input.demotionCauseIds.includes(c.causeId))))return block('unresolved_review');
  if(current.status==='demotion_candidate')return block('current_demotion');
  // Correction of every original finding is distinct from rehabilitation.
  // A low sample does not prevent correction of a disproved finding, but
  // it cannot itself serve as evidence of sustained reliable work.
  if(original.every(c=>c!.decision==='reversed'||(c!.decision==='confirmed'&&!c!.performerAtFault)))
    return {status:'review_candidate',basis:'corrected_findings'};
  if(current.status==='insufficient_sample')return block('insufficient_sample');
  const p=input.recoveryPolicy;
  if(!p||!positive(p.minimumElapsedMs)||!positive(p.minimumCleanJobs))return block('recovery_policy_required');
  const work=input.workEvidence;
  if(!work||work.complete!==true||work.fromMs!==input.demotedAtMs||work.throughMs!==input.nowMs||
    !instant(work.cleanJobs))return block('recovery_evidence_incomplete');
  if(input.causes.some(c=>c.decision==='confirmed'&&c.performerAtFault&&c.severity!=='ordinary'&&
      c.occurredAtMs>=input.demotedAtMs))return block('new_serious_violation');
  if(input.nowMs-input.demotedAtMs<p.minimumElapsedMs||work.cleanJobs<p.minimumCleanJobs)
    return block('recovery_requirements_not_met');
  return {status:'review_candidate',basis:'sustained_work'};
}
