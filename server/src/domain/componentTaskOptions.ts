import {z} from 'zod';
import type {ComponentTaskAction,ComponentTaskScope,projectComponentServiceTask} from '../domain/componentServiceTask.ts';
import {componentTaskKey} from '../domain/componentServiceTask.ts';
const id=z.string().uuid().transform(v=>v.toLowerCase());
const label=z.string().trim().min(1).max(200);
const ms=z.number().int().safe().nonnegative().max(8640000000000000);
const kind=z.enum(['assigned','accepted','unassigned','rescheduled','completed','cancelled']);
const schema=z.object({
  audience:z.enum(['owner','mechanic']),allowed:z.array(kind).max(6),
  assignees:z.array(z.object({membershipId:id,userId:id,label}).strict()).max(100),
  repairs:z.array(z.object({kind:z.enum(['internal_repair','external_repair']),repairId:id,confirmationRef:id,finishedAtMs:ms,label}).strict()).max(100),
}).strict();
export type ComponentTaskOptions=z.infer<typeof schema>;
type Task=ReturnType<typeof projectComponentServiceTask>;
export function validateComponentTaskOptions(raw:unknown,s:ComponentTaskScope,t:Task,actorId:string,now:number){
  const p=schema.parse(raw),allowed=p.allowed;
  if(componentTaskKey(t)!==componentTaskKey(s)||new Set(allowed).size!==allowed.length||
    new Set(p.assignees.map(a=>a.membershipId)).size!==p.assignees.length||
    new Set(p.repairs.map(r=>r.confirmationRef)).size!==p.repairs.length||
    p.assignees.some(a=>a.userId===actorId)||p.repairs.some(r=>r.finishedAtMs<t.openedAtMs||r.finishedAtMs>now))
    throw new Error('invalid_component_task_options');
  if(t.state==='completed'||t.state==='cancelled')throw new Error('component_task_terminal');
  if(p.audience==='mechanic'){
    if(t.assignee?.userId!==actorId||allowed.some(a=>a!=='accepted')||
      p.assignees.length||p.repairs.length||(allowed.includes('accepted')&&t.state!=='assigned'))
      throw new Error('invalid_mechanic_task_options');
  }else if(allowed.includes('accepted')||(allowed.includes('unassigned')&&!t.assignee)||
    (!allowed.includes('assigned')&&p.assignees.length)||(!allowed.includes('completed')&&p.repairs.length))
    throw new Error('invalid_owner_task_options');
  return {key:componentTaskKey(s),version:t.version,state:t.state,...p};
}
export function selectedTaskAction(options:ComponentTaskOptions,a:ComponentTaskAction){
  if(a.kind==='opened'||!options.allowed.includes(a.kind))return false;
  if(a.kind==='assigned')return options.assignees.some(x=>x.membershipId===a.assignee.membershipId&&x.userId===a.assignee.userId);
  if(a.kind==='completed')return options.repairs.some(x=>x.kind===a.evidence.kind&&x.repairId===a.evidence.repairId&&
    x.confirmationRef===a.evidence.confirmationRef&&x.finishedAtMs===a.evidence.finishedAtMs);
  return true;
}
