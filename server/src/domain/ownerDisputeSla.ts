import {createHash} from 'node:crypto';

type Priority=1|2|3;
type Rule={dueAfterMs:number;remindBeforeMs:number;escalateAfterMs:number;unassignedAfterMs:number};
export type DisputeSlaPolicy={version:string;rules:Record<Priority,Rule>};
export type DisputeSlaInput={caseId:string;generation:string;priority:number;openedAt:number;effectiveAssigneeId:string|null};
const MAX_DURATION=365*86400000;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const event=/^(0|[1-9][0-9]{0,18})$/;
const stamp=(v:number)=>Number.isSafeInteger(v)&&v>=0&&v<=8640000000000000;
const duration=(v:number)=>Number.isSafeInteger(v)&&v>=0&&v<=MAX_DURATION;
export function validateDisputeSlaPolicy(policy:DisputeSlaPolicy){
  if(!policy||typeof policy.version!=='string'||!/^[a-zA-Z0-9_-]{1,60}$/.test(policy.version)||!policy.rules)
    throw Error('Invalid dispute SLA policy');
  for(const p of [1,2,3] as const){
    const r=policy.rules[p];
    if(!r||!duration(r.dueAfterMs)||r.dueAfterMs===0||!duration(r.remindBeforeMs)||
      r.remindBeforeMs>r.dueAfterMs||!duration(r.escalateAfterMs)||!duration(r.unassignedAfterMs)||
      r.unassignedAfterMs>r.dueAfterMs)throw Error('Invalid dispute SLA rule');
  }
  return policy;
}
function token(input:DisputeSlaInput,policy:DisputeSlaPolicy,kind:string){
  const r=policy.rules[input.priority as Priority];
  return createHash('sha256').update(JSON.stringify(['dispute-sla-v1',input.caseId,input.generation,
    input.openedAt,input.priority,policy.version,r.dueAfterMs,r.remindBeforeMs,r.escalateAfterMs,r.unassignedAfterMs,kind])).digest('hex');
}
export function evaluateDisputeSla(input:DisputeSlaInput,policy:DisputeSlaPolicy,asOf:number){
  validateDisputeSlaPolicy(policy);
  if(!stamp(asOf)||!stamp(input.openedAt)||input.openedAt>asOf||!uuid.test(input.caseId)||
    !event.test(input.generation)||![1,2,3].includes(input.priority)||
    (input.effectiveAssigneeId!==null&&!uuid.test(input.effectiveAssigneeId)))throw Error('Invalid dispute SLA evidence');
  const r=policy.rules[input.priority as Priority],dueAt=input.openedAt+r.dueAfterMs,
    escalateAt=dueAt+r.escalateAfterMs,unassignedAt=input.openedAt+r.unassignedAfterMs;
  if(!stamp(dueAt)||!stamp(escalateAt)||!stamp(unassignedAt))throw Error('Invalid dispute SLA deadline');
  const overdue=asOf>=dueAt;
  // A reminder is an observation candidate, not an instruction to send. One
  // stable key per generation/rule/condition, unaffected by reassignment.
  const signals: {kind:'reminder'|'overdue'|'escalation'|'unassigned';key:string}[]=[];
  function add(kind:typeof signals[number]['kind']){signals.push({kind,key:token(input,policy,kind)});}
  if(asOf>=escalateAt)add('escalation');
  else if(overdue)add('overdue');
  else if(r.remindBeforeMs>0&&asOf>=dueAt-r.remindBeforeMs)add('reminder');
  if(input.effectiveAssigneeId===null&&asOf>=unassignedAt)add('unassigned');
  return {...input,dueAt,escalateAt,overdue,signals,policyVersion:policy.version};
}
