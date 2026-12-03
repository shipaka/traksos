import { createHash } from 'node:crypto';
import { z } from 'zod';
import { inspectDeferredDecisions, type ArtifactStatus } from './deferredSitrakDecisions.ts';
import { buildDeferredSitrakWorkbench } from './deferredSitrakWorkbench.ts';

const sha=(b:Buffer|string)=>createHash('sha256').update(b).digest('hex');
const digest=z.string().regex(/^[a-f0-9]{64}$/);
const note=(max:number)=>z.string().trim().min(1).max(max).refine(v=>!/[\u0000-\u001f\u007f]/.test(v));
const date=z.string().datetime({offset:true});
const responseSchema=z.object({
  packetSha256:digest,
  moderator:note(120),
  reviewedAt:date,
  decision:z.enum(['request_more_evidence','decline','recommend_manual_staging']),
  technicalBasis:note(2000),
  rightsBasis:note(2000),
  catalogDisposition:z.enum(['no_match_in_snapshot','existing_match_requires_reconciliation','not_reviewed']),
  catalogBasis:note(2000),
  checks:z.object({documentReviewed:z.boolean(),observationReviewed:z.boolean(),scopeReviewed:z.boolean(),reuseRightsReviewed:z.boolean()}).strict()
}).strict();

export interface ModerationInputs {
  source:Buffer; registry:Buffer; evidence:Buffer; journal:Buffer; snapshot:Buffer;
  verify:(hash:string)=>ArtifactStatus;
  asOf:string;
}
const MAX_SNAPSHOT_AGE_MS=24*60*60*1000;
const parse=(b:Buffer):unknown=>JSON.parse(b.toString('utf8'));

// Produces an operator-local review report, deliberately incompatible with the staging intake schema.
// The supplied snapshot is a comparison aid, never a proof of current database state.
export function buildDeferredModeration(input:ModerationInputs){
  const asOf=date.parse(input.asOf), now=Date.parse(asOf);
  const evidence=parse(input.evidence);
  const review=inspectDeferredDecisions(input.source,input.registry,input.evidence,parse(input.journal),input.verify);
  const workbench=buildDeferredSitrakWorkbench(input.source,input.registry,evidence,parse(input.snapshot));
  const capturedAt=workbench.snapshotCapturedAt;
  if(!capturedAt)throw Error('Catalog snapshot required');
  const snapshotAgeMs=now-Date.parse(capturedAt);
  const snapshotStatus=snapshotAgeMs<0?'future':snapshotAgeMs>MAX_SNAPSHOT_AGE_MS?'stale':'within_review_window';
  const bindings={
    sourceSha256:sha(input.source),registrySha256:sha(input.registry),
    evidenceSha256:sha(input.evidence),journalSha256:sha(input.journal),
    journalHeadSha256:review.headSha256,catalogSnapshotSha256:sha(input.snapshot)
  };
  const items=new Map(workbench.workItems.map(x=>[x.sourceRow,x]));
  const packets=[];
  const held=[];
  for(const state of review.state){
    const row=items.get(state.sourceRow)!;
    const blockers:string[]=[];
    if(!state.recommendationStillComplete)blockers.push('no_current_complete_operator_recommendation');
    if(snapshotStatus!=='within_review_window')blockers.push('catalog_snapshot_outside_review_window');
    if(state.lastDecision&&Date.parse(state.lastDecision.at)>now)blockers.push('operator_decision_in_future');
    if(row.proposals.length!==1)blockers.push('exactly_one_proposal_required');
    const proposal=row.proposals[0];
    if(!proposal||!['matches_require_review','no_matches_in_supplied_snapshot'].includes(proposal.comparison))blockers.push('catalog_comparison_unavailable');
    if(row.kind!=='evidence_review')blockers.push('not_an_independent_dtc');
    if(blockers.length||!proposal||!state.lastDecision){
      held.push({sourceRow:state.sourceRow,blockers});continue;
    }
    const body={
      schema:'traksos.dtc.deferred-moderation-packet.v1' as const,
      bindings,sourceRow:state.sourceRow,sourceSystem:row.sourceSystem,
      rawIdentifier:row.rawIdentifier,relatedSourceRows:row.relatedSourceRows,
      priorJournalFinding:row.priorJournalFinding??null,
      operatorRecommendation:state.lastDecision,proposal,
      snapshotCapturedAt:capturedAt,
      requiredChecks:['technical_document','observed_response','exact_ecu_scope','reuse_rights','catalog_reconciliation'],
      publicationAllowed:false as const,importAllowed:false as const
    };
    packets.push({...body,packetSha256:sha(JSON.stringify(body))});
  }
  return {schema:'traksos.dtc.deferred-moderation-report.v1',asOf,bindings,snapshotStatus,
    snapshotCapturedAt:capturedAt,total:review.state.length,packets,held,publishable:0,importable:0};
}

// Rebuild using current bytes and artifact checks; a response cannot refer to an obsolete packet.
// Moderator name is self-declared, not authentication. No approval or database mutation is performed.
export function inspectDeferredModerationResponse(input:ModerationInputs,responseInput:unknown){
  const response=responseSchema.parse(responseInput);
  const report=buildDeferredModeration(input);
  const packet=report.packets.find(p=>p.packetSha256===response.packetSha256);
  if(!packet)throw Error('Packet is unavailable or no longer current');
  const blockers:string[]=[];
  if(response.moderator.normalize('NFKC').toLowerCase()===packet.operatorRecommendation.operator.normalize('NFKC').toLowerCase())blockers.push('independent_moderator_required');
  const reviewed=Date.parse(response.reviewedAt);
  if(reviewed<Date.parse(packet.operatorRecommendation.at)||reviewed<Date.parse(packet.snapshotCapturedAt)||reviewed>Date.parse(report.asOf))blockers.push('invalid_review_time');
  if(response.decision==='recommend_manual_staging'){
    if(!Object.values(response.checks).every(Boolean))blockers.push('incomplete_manual_checks');
    if(packet.proposal.comparison==='matches_require_review')blockers.push('catalog_match_needs_separate_reconciliation');
    if(response.catalogDisposition!=='no_match_in_snapshot'||packet.proposal.comparison!=='no_matches_in_supplied_snapshot')blockers.push('catalog_disposition_not_clear');
  }
  const status=blockers.length?'hold':response.decision==='recommend_manual_staging'?'manual_staging_review_recommended':response.decision;
  return {sourceRow:packet.sourceRow,packetSha256:packet.packetSha256,response,blockers,status,
    publicationAllowed:false,importAllowed:false};
}
