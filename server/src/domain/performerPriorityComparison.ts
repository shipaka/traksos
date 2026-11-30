import {previewPerformerPriority} from './performerReliabilityProjection.ts';
import type {ReliabilityResult} from './performerReliability.ts';

type ComparisonEvidence=
  | {source:'registered_partial_snapshot'}
  | {source:'synthetic_complete_fixture';assessments:ReadonlyMap<string,ReliabilityResult>};
type Result=
  | {status:'blocked';reason:'invalid_input'|'incomplete_evidence'|'manual_safety_review';baselineIds:string[]}
  | {status:'synthetic_comparison';baselineIds:string[];proposedIds:string[];enteredIds:string[];exitedIds:string[];
     retainedMoves:{id:string;from:number;to:number}[];demotedIds:string[]};

/** Offline diagnostic only. The production snapshot explicitly lacks full
 * coverage; no caller can enable live ranking through this interface.
 * Input is the complete already eligible, currently ordered candidate set,
 * BEFORE the caller's existing result cap. Never alters its input.
 */
export function comparePerformerPriority(
  orderedEligibleIds:readonly string[],existingLimit:number,evidence:ComparisonEvidence
):Result{
  if(!Array.isArray(orderedEligibleIds)||!Number.isSafeInteger(existingLimit)||existingLimit<1||
    orderedEligibleIds.some(id=>typeof id!=='string'||!id||id!==id.trim())||
    new Set(orderedEligibleIds).size!==orderedEligibleIds.length)
    return {status:'blocked',reason:'invalid_input',baselineIds:[]};
  const baselineIds=orderedEligibleIds.slice(0,existingLimit);
  if(evidence.source!=='synthetic_complete_fixture')
    return {status:'blocked',reason:'incomplete_evidence',baselineIds};
  const projected=previewPerformerPriority(orderedEligibleIds,evidence.assessments,true);
  if(projected.status==='blocked')return {status:'blocked',
    reason:projected.reason==='invalid_candidates'?'invalid_input':projected.reason,baselineIds};
  const proposedIds=projected.orderedIds.slice(0,existingLimit);
  const before=new Map(baselineIds.map((id,i)=>[id,i+1]));
  const after=new Set(proposedIds);
  return {status:'synthetic_comparison',baselineIds,proposedIds,
    enteredIds:proposedIds.filter(id=>!before.has(id)),
    exitedIds:baselineIds.filter(id=>!after.has(id)),
    retainedMoves:proposedIds.flatMap((id,i)=>{
      const from=before.get(id);
      return from!==undefined&&from!==i+1?[{id,from,to:i+1}]:[];
    }),demotedIds:projected.demotedIds};
}
