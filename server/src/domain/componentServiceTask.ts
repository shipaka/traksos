// Planning layer only. Actual work remains in the canonical repair history.
export interface ComponentTaskScope{
  organizationId:string;vehicleId:string;componentId:string;installationEventId:string;policyRevisionId:string;
}
export interface TaskAssignee{membershipId:string;userId:string}
export interface ConfirmedServiceEvidence{
  kind:'internal_repair'|'external_repair';repairId:string;confirmationRef:string;
  finishedAtMs:number;
}
export type ComponentTaskAction=
  |{kind:'opened';plannedAtMs:number|null}
  |{kind:'assigned';assignee:TaskAssignee}
  |{kind:'accepted'}
  |{kind:'unassigned';reason:string}
  |{kind:'rescheduled';plannedAtMs:number|null}
  |{kind:'completed';evidence:ConfirmedServiceEvidence}
  |{kind:'cancelled';reason:string};
export type ComponentTaskEvent=ComponentTaskAction&{eventId:string;actorId:string;atMs:number};
export type ComponentTaskState='planned'|'assigned'|'accepted'|'completed'|'cancelled';
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const ms=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=8640000000000000;
const reason=(v:unknown)=>typeof v==='string'&&v.trim().length>0&&v.length<=2000;
function fail(code:string):never{throw new Error(code);}
export function componentTaskKey(s:ComponentTaskScope){
  const values=[s.organizationId,s.vehicleId,s.componentId,s.installationEventId,s.policyRevisionId];
  if(!values.every(uuid))fail('invalid_component_task_scope');
  return JSON.stringify(values);
}
export function projectComponentServiceTask(scope:ComponentTaskScope,events:readonly ComponentTaskEvent[],asOfMs:number){
  componentTaskKey(scope);
  if(!ms(asOfMs)||!events.length||events.length>1000||events[0].kind!=='opened')
    fail('invalid_component_task_history');
  let state:ComponentTaskState='planned',assignee:TaskAssignee|null=null,plannedAtMs:number|null=null;
  let completed:ConfirmedServiceEvidence|null=null,completedAtMs:number|null=null,lastAt=-1,openedAtMs=0;
  let acceptedAtMs:number|null=null;
  const seen=new Set<string>();
  const checkDate=(v:number|null,e:ComponentTaskEvent)=>{if(v!==null&&(!ms(v)||v<e.atMs))fail('invalid_component_task_plan');};
  for(const [i,e] of events.entries()){
    if(!uuid(e.eventId)||seen.has(e.eventId)||!uuid(e.actorId)||!ms(e.atMs)||e.atMs<lastAt||e.atMs>asOfMs)
      fail('invalid_component_task_event');
    if(state==='completed'||state==='cancelled')fail('component_task_terminal');
    seen.add(e.eventId);lastAt=e.atMs;
    switch(e.kind){
      case 'opened':
        if(i!==0)fail('component_task_already_open');
        checkDate(e.plannedAtMs,e);plannedAtMs=e.plannedAtMs;openedAtMs=e.atMs;break;
      case 'assigned':
        if(!e.assignee||!uuid(e.assignee.membershipId)||!uuid(e.assignee.userId)||
          e.assignee.userId===e.actorId||(assignee?.userId===e.assignee.userId&&assignee.membershipId===e.assignee.membershipId))
          fail('invalid_component_task_assignee');
        assignee={...e.assignee};state='assigned';acceptedAtMs=null;break;
      case 'accepted':
        if(state!=='assigned'||assignee?.userId!==e.actorId)fail('component_task_acceptance_forbidden');
        state='accepted';acceptedAtMs=e.atMs;break;
      case 'unassigned':
        if(!assignee||!reason(e.reason))fail('invalid_component_task_unassignment');
        assignee=null;acceptedAtMs=null;state='planned';break;
      case 'rescheduled':
        checkDate(e.plannedAtMs,e);
        if(plannedAtMs===e.plannedAtMs)fail('component_task_plan_unchanged');
        plannedAtMs=e.plannedAtMs;break;
      case 'completed':{
        // Authorization must independently verify the exact confirmed repair
        // covers this component, mounting and service policy.
        const v=e.evidence;
        if(!v||!['internal_repair','external_repair'].includes(v.kind)||!uuid(v.repairId)||
          !uuid(v.confirmationRef)||!ms(v.finishedAtMs)||v.finishedAtMs<openedAtMs||v.finishedAtMs>e.atMs)
          fail('component_task_confirmation_required');
        completed={...v};completedAtMs=e.atMs;state='completed';break;
      }
      case 'cancelled':
        if(!reason(e.reason))fail('invalid_component_task_cancellation');
        state='cancelled';break;
      default:fail('invalid_component_task_event');
    }
  }
  return {...scope,version:events.length,state,assignee,plannedAtMs,openedAtMs,acceptedAtMs,completed,completedAtMs,
    overdue:state!=='completed'&&state!=='cancelled'&&plannedAtMs!==null&&plannedAtMs<asOfMs,
    lastAtMs:lastAt,policyReset:false as const,repairCreated:false as const,financialOperationCreated:false as const};
}
