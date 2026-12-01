import { z } from 'zod';

const uuid=z.string().uuid().transform(v=>v.toLowerCase());
const note=z.string().trim().min(1).max(2000);
const day=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v=>{
  const d=new Date(v+'T00:00:00Z');
  return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v;
});
const assignment=uuid.nullable();
export const taskCommand=z.discriminatedUnion('kind',[
  z.object({kind:z.literal('propose'),sheetId:uuid,sourceRevision:z.number().int().min(1).max(10000),
    defectId:z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),work:note,dueOn:day.nullable(),assignment}).strict(),
  z.object({kind:z.literal('approve'),note}).strict(),
  z.object({kind:z.literal('start'),note}).strict(),
  z.object({kind:z.literal('report'),note}).strict(),
  z.object({kind:z.literal('close'),note}).strict(),
  z.object({kind:z.literal('reject'),note}).strict(),
  z.object({kind:z.literal('reassign'),assignment,note}).strict(),
]);
export type TaskCommand=z.output<typeof taskCommand>;
export type TaskStatus='proposed'|'approved'|'in_progress'|'reported'|'closed'|'rejected';
export type TaskAccess=Readonly<{
  actorId:string;organizationId:string;vehicleId:string;
  role:'owner'|'mechanic';actorAssignment:string|null;
  canPropose:boolean;canDecide:boolean;canExecute:boolean;canReassign:boolean;
  // Only live, separately authorized assignment scopes, checked under locks.
  targetAssignment:string|null;
}>;
export type TaskRevision=Readonly<{
  taskId:string;organizationId:string;vehicleId:string;sourceSheetId:string;
  sourceRevision:number;sourceDefectId:string;work:string;dueOn:string|null;
  assignment:string|null;revision:number;status:TaskStatus;createdBy:string;
  changedBy:string;changedAt:string;event:TaskCommand['kind'];eventNote:string|null;
}>;
export class TaskError extends Error{
  constructor(public readonly code:'forbidden'|'stale_revision'|'invalid_transition'|'invalid_time'){super(code)}
}
function requireAccess(ok:boolean){if(!ok)throw new TaskError('forbidden')}
function stamp(at:string,previous?:TaskRevision){
  const n=Date.parse(at);
  if(!Number.isFinite(n)||(previous&&n<Date.parse(previous.changedAt)))throw new TaskError('invalid_time');
  return new Date(n).toISOString();
}
function verifyAssignment(a:TaskAccess,target:string|null){
  requireAccess(target===a.targetAssignment);
  if(a.role==='mechanic')requireAccess(target!==null&&target===a.actorAssignment);
}
export function proposeTask(id:string,command:TaskCommand,a:TaskAccess,at:string):TaskRevision{
  if(command.kind!=='propose')throw new TaskError('invalid_transition');
  requireAccess(a.canPropose);
  verifyAssignment(a,command.assignment);
  return {taskId:uuid.parse(id),organizationId:uuid.parse(a.organizationId),vehicleId:uuid.parse(a.vehicleId),
    sourceSheetId:command.sheetId,sourceRevision:command.sourceRevision,sourceDefectId:command.defectId,
    work:command.work,dueOn:command.dueOn,assignment:command.assignment,revision:1,status:'proposed',
    createdBy:a.actorId,changedBy:a.actorId,changedAt:stamp(at),event:'propose',eventNote:null};
}
export function advanceTask(previous:TaskRevision,expected:number,command:TaskCommand,a:TaskAccess,at:string):TaskRevision{
  requireAccess(previous.organizationId===a.organizationId&&previous.vehicleId===a.vehicleId);
  if(previous.revision!==expected||previous.revision>=10000)throw new TaskError('stale_revision');
  if(command.kind==='propose'||['closed','rejected'].includes(previous.status))throw new TaskError('invalid_transition');
  let status=previous.status,assignment=previous.assignment;
  const owner=()=>requireAccess(a.role==='owner'&&a.canDecide);
  const mechanic=()=>requireAccess(a.role==='mechanic'&&a.canExecute&&
    assignment!==null&&assignment===a.actorAssignment);
  const transition=(from:TaskStatus,to:TaskStatus)=>{
    if(status!==from)throw new TaskError('invalid_transition');status=to;
  };
  switch(command.kind){
    case 'approve':owner();transition('proposed','approved');break;
    case 'reject':owner();transition('proposed','rejected');break;
    case 'start':mechanic();transition('approved','in_progress');break;
    case 'report':mechanic();transition('in_progress','reported');break;
    case 'close':owner();transition('reported','closed');break;
    case 'reassign':
      requireAccess(a.role==='owner'&&a.canReassign);
      verifyAssignment(a,command.assignment);
      // Preserve current state and every previous author; null is an explicit
      // return to owner responsibility, not cancellation of work.
      assignment=command.assignment;break;
  }
  return {...previous,status,assignment,revision:previous.revision+1,
    changedBy:a.actorId,changedAt:stamp(at,previous),event:command.kind,eventNote:command.note};
}
